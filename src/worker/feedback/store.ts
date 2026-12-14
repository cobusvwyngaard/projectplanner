// The only code that writes the `feedback` table (see docs/architecture.md,
// "Feedback"). Feedback is not board data and never goes through mutate();
// like sessions, each create and each status change commits in one db.batch()
// with an events row, and the event never carries the feedback text, the
// note, the audio or the transcript.

import type { Feedback, FeedbackKind, FeedbackStatus, FeedbackTranscriptStatus, Id } from "../../shared/types";
import { ConflictError, NotFoundError } from "../lib/errors";
import { addMs, iso } from "../lib/time";
import { ulid } from "../lib/ulid";
import { humanActor } from "../mutate/actor";
import { eventStatement } from "../mutate/events";

/** Columns the API returns: everything except the retry bookkeeping. */
export const FEEDBACK_COLUMNS =
  "id, author_user_id, kind, text, audio_key, audio_mime, audio_bytes, transcript_status, page, status, handled_note, handled_at, created_at";

export interface NewFeedback {
  id: Id;
  authorUserId: Id;
  kind: FeedbackKind;
  text: string | null;
  audio: { key: string; mime: string; bytes: number } | null;
  page: string;
}

export async function loadFeedback(db: D1Database, id: Id): Promise<Feedback | null> {
  return db.prepare(`SELECT ${FEEDBACK_COLUMNS} FROM feedback WHERE id = ?`).bind(id).first<Feedback>();
}

/** Every piece of feedback, newest first. */
export async function listFeedback(db: D1Database): Promise<Feedback[]> {
  const { results } = await db
    .prepare(`SELECT ${FEEDBACK_COLUMNS} FROM feedback ORDER BY created_at DESC, id DESC`)
    .all<Feedback>();
  return results;
}

/** Create one piece of feedback and its "left feedback" event together. */
export async function createFeedback(db: D1Database, input: NewFeedback, now: Date = new Date()): Promise<Feedback> {
  const ts = iso(now);
  const transcript: FeedbackTranscriptStatus = input.kind === "voice" ? "pending" : "none";
  await db.batch([
    db
      .prepare(
        `INSERT INTO feedback (id, author_user_id, kind, text, audio_key, audio_mime, audio_bytes,
           transcript_status, page, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', ?)`,
      )
      .bind(
        input.id,
        input.authorUserId,
        input.kind,
        input.text,
        input.audio?.key ?? null,
        input.audio?.mime ?? null,
        input.audio?.bytes ?? null,
        transcript,
        input.page,
        ts,
      ),
    eventStatement(db, {
      id: ulid(now.getTime()),
      ts,
      actor: humanActor(input.authorUserId),
      entityType: "feedback",
      entityId: input.id,
      action: "create",
      before: null,
      after: { kind: input.kind, page: input.page, status: "new" },
      sourceCaptureIds: null,
      revertsEventId: null,
    }),
  ]);
  const row = await loadFeedback(db, input.id);
  if (!row) throw new NotFoundError(`No feedback with id ${input.id}.`);
  return row;
}

function statusStatements(
  db: D1Database,
  userId: Id,
  id: Id,
  from: FeedbackStatus,
  to: FeedbackStatus,
  note: string | null | undefined,
  now: Date,
): D1PreparedStatement[] {
  const ts = iso(now);
  const handledAt = to === "new" ? null : ts;
  // Reopening clears the note; otherwise the note changes only when one is given.
  const setNote = to === "new" || note !== undefined ? 1 : 0;
  const noteValue = to === "new" ? null : (note ?? null);
  return [
    db
      .prepare(
        `UPDATE feedback
         SET status = ?, handled_at = ?, handled_note = CASE WHEN ? = 1 THEN ? ELSE handled_note END
         WHERE id = ? AND status = ?`,
      )
      .bind(to, handledAt, setNote, noteValue, id, from),
    db.prepare(`INSERT INTO write_guard (expected, actual, reason) VALUES (1, changes(), 'stale')`),
    eventStatement(db, {
      id: ulid(now.getTime()),
      ts,
      actor: humanActor(userId),
      entityType: "feedback",
      entityId: id,
      action: "update",
      before: { status: from },
      after: { status: to },
      sourceCaptureIds: null,
      revertsEventId: null,
    }),
  ];
}

function isStale(err: unknown): boolean {
  return err instanceof Error && err.message.includes("write_guard:stale");
}

/**
 * Change the status of one piece of feedback (and its note). A change of
 * status writes one event; changing only the note writes none.
 */
export async function setFeedbackStatus(
  db: D1Database,
  userId: Id,
  id: Id,
  status: FeedbackStatus,
  note: string | null | undefined,
  now: Date = new Date(),
): Promise<Feedback> {
  const current = await loadFeedback(db, id);
  if (!current) throw new NotFoundError(`No feedback with id ${id}.`);
  try {
    if (current.status !== status) {
      await db.batch(statusStatements(db, userId, id, current.status, status, note, now));
    } else if (note !== undefined) {
      await db.prepare(`UPDATE feedback SET handled_note = ? WHERE id = ?`).bind(note, id).run();
    }
  } catch (err) {
    if (isStale(err)) throw new ConflictError("This feedback was changed by someone else. Try again.");
    throw err;
  }
  const row = await loadFeedback(db, id);
  if (!row) throw new NotFoundError(`No feedback with id ${id}.`);
  return row;
}

/** Mark the given items (all of them `new`) as saved in the repository, one event each. */
export async function markInRepo(db: D1Database, userId: Id, ids: readonly Id[], now: Date = new Date()): Promise<void> {
  if (ids.length === 0) return;
  try {
    await db.batch(ids.flatMap((id) => statusStatements(db, userId, id, "new", "in_repo", undefined, now)));
  } catch (err) {
    if (isStale(err)) throw new ConflictError("Some feedback changed while the file was made. Download it again.");
    throw err;
  }
}

/** Record what transcription found out. This is not a status change, so it writes no event. */
export async function recordTranscription(
  db: D1Database,
  id: Id,
  status: FeedbackTranscriptStatus,
  text: string | null,
): Promise<void> {
  await db
    .prepare(`UPDATE feedback SET transcript_status = ?, text = COALESCE(?, text) WHERE id = ?`)
    .bind(status, text, id)
    .run();
}

/** Claim the right to transcribe for 15 minutes; false when another attempt holds it or the limit is reached. */
export async function acquire(db: D1Database, id: Id, now: Date): Promise<boolean> {
  const res = await db
    .prepare(
      `UPDATE feedback SET transcribe_attempts = transcribe_attempts + 1, transcribe_next_at = ?
       WHERE id = ? AND transcript_status IN ('pending','failed')
         AND (transcribe_next_at IS NULL OR transcribe_next_at <= ?)
         AND transcribe_attempts < 5`,
    )
    .bind(iso(addMs(now, 15 * 60_000)), id, iso(now))
    .run();
  return res.meta.changes === 1;
}

export async function backoff(db: D1Database, id: Id, when: Date): Promise<void> {
  await db.prepare(`UPDATE feedback SET transcribe_next_at = ? WHERE id = ?`).bind(iso(when), id).run();
}

export async function resetLease(db: D1Database, id: Id): Promise<void> {
  await db.prepare(`UPDATE feedback SET transcribe_attempts = 0, transcribe_next_at = NULL WHERE id = ?`).bind(id).run();
}
