// One event in words (item history and Activity view), its field-level diff,
// the Claude run and source captures behind it, and Revert with its conflict
// confirmation.

import { useState, type ReactNode } from "react";
import type { RevertConflictView, RevertResponse } from "../../shared/api";
import type { Capture, Id, ItemRef, PlannerEvent, Run } from "../../shared/types";
import { api, revertConflicts } from "../api";
import type { FeedEntry } from "../lib/activity";
import { describeEvent, fieldLabel, type DescribeContext, type FieldChange } from "../lib/events";
import { UndoIcon } from "./icons";
import { followLink, itemHref, openItem } from "../router";
import { store } from "../store";
import { reportError, showToast } from "../toast";
import { eventActor } from "../../shared/actors";
import { ActorAvatar, TimeAgo } from "./ui";
import { CaptureAudio } from "../capture/AudioPlayer";

export function ChangeList({ changes }: { changes: readonly FieldChange[] }) {
  if (changes.length === 0) return null;
  return (
    <ul className="diff">
      {changes.map((change) => (
        <li key={change.field}>
          <span className="diff-field">{change.label}:</span>{" "}
          {change.before !== null && (
            <>
              <Value text={change.before} colour={change.beforeColour} old />
              <span className="diff-arrow" aria-label="changed to">
                {" → "}
              </span>
            </>
          )}
          <Value text={change.after} colour={change.afterColour} />
        </li>
      ))}
    </ul>
  );
}

function Value({ text, colour, old = false }: { text: string; colour?: string | null | undefined; old?: boolean }) {
  return (
    <span className={old ? "diff-old" : "diff-new"}>
      {colour && <span className="swatch" style={{ background: colour }} aria-hidden="true" />}
      {text}
    </span>
  );
}

/**
 * "Cobus ticked off the task “Book flights”"; the title can be a button. In
 * an item's own history (`self`) the item is "this task" instead of its title.
 */
export function EventSentence({
  event,
  ctx,
  self = false,
  open,
}: {
  event: PlannerEvent;
  ctx: DescribeContext;
  self?: boolean;
  /** The item the title links to (opens the item panel) */
  open?: ItemRef | undefined;
}) {
  const view = describeEvent(event, ctx);
  const noun = self ? `this ${event.entity_type}` : view.noun;
  let title: ReactNode = null;
  if (!self && view.title !== null) {
    const quoted = `“${view.title}”`;
    title = open ? (
      <a className="event-link" href={itemHref(open)} onClick={(e) => followLink(e, () => openItem(open))}>
        {quoted}
      </a>
    ) : (
      <span className="event-title">{quoted}</span>
    );
  }
  return (
    <span className="event-sentence">
      <span className={`badge badge--${event.actor_kind}`}>{view.actor}</span> {view.verb}
      {noun && ` ${noun}`}
      {title && <> {title}</>}
      {view.suffix && ` ${view.suffix}`}
    </span>
  );
}

function CaptureView({ capture, ctx }: { capture: Capture; ctx: DescribeContext }) {
  const kind =
    capture.kind === "voice" ? "Voice note" : capture.kind === "file" ? "Audio file" : capture.kind === "email" ? "Email" : "Typed note";
  const author =
    capture.author_user_id === null
      ? "Email"
      : "get" in ctx.users
        ? ctx.users.get(capture.author_user_id)?.display_name
        : undefined;
  return (
    <figure className="capture">
      <figcaption>
        {kind}
        {author && ` by ${author}`} · <TimeAgo ts={capture.created_at} />
      </figcaption>
      {capture.text ? (
        <blockquote className="capture-text">{capture.text}</blockquote>
      ) : (
        <p className="muted">
          {capture.transcript_status === "pending" ? "Transcription in progress." : "No transcript."}
        </p>
      )}
      {capture.r2_key && <CaptureAudio captureId={capture.id} durationS={capture.duration_s} />}
    </figure>
  );
}

export interface EventExtras {
  runs: ReadonlyMap<Id, Run>;
  captures?: ReadonlyMap<Id, Capture>;
}

/**
 * One event: sentence, time, diff and Revert. In an item's history it also
 * shows Claude's run (intent and summary) and the captures behind the change;
 * in the Activity feed a Claude change names its run, which filters the feed.
 */
export function EventEntry({
  event,
  ctx,
  extras,
  self = false,
  open,
  onRunClick,
  avatar = false,
  onReverted,
}: {
  event: PlannerEvent;
  ctx: DescribeContext;
  extras: EventExtras;
  /** The event is about the item whose history this is */
  self?: boolean;
  /** The item the title links to */
  open?: ItemRef | undefined;
  /** Feed rows: show the run as a button that calls this */
  onRunClick?: ((runId: Id) => void) | undefined;
  /** Draw who did it as an avatar before the sentence (the item panel's history) */
  avatar?: boolean;
  onReverted: () => void;
}) {
  const view = describeEvent(event, ctx);
  // Where a card moved or how big it became is never shown as numbers; the sentence says "moved" or "resized".
  const changes = view.changes.filter((change) => change.field !== "position" && change.field !== "size");
  const revert = useRevert((confirm) => api.revertEvent(event.id, confirm), onReverted);
  const run = event.run_id ? extras.runs.get(event.run_id) : undefined;
  const sources = (event.source_capture_ids ?? []).flatMap((id) => {
    const capture = extras.captures?.get(id);
    return capture ? [capture] : [];
  });
  return (
    <li className={`event event--${event.actor_kind}${avatar ? " event--avatar" : ""}`}>
      {avatar && <ActorAvatar actor={eventActor(event)} />}
      <div className="event-head">
        <EventSentence event={event} ctx={ctx} self={self} open={open} />
        <span className="event-meta">
          <TimeAgo ts={event.ts} />
          {view.revertible && <RevertButton revert={revert} label="Revert" title="Undo this change" icon={<UndoIcon size={16} />} />}
        </span>
      </div>
      {event.reverts_event_id !== null && <p className="muted small">Undoes an earlier change.</p>}
      <ChangeList changes={changes} />
      {event.actor_kind === "claude" && onRunClick && event.run_id !== null && (
        <p className="run-tag">
          <span className="run-label">Run:</span>{" "}
          <button type="button" className="link-button" onClick={() => event.run_id !== null && onRunClick(event.run_id)}>
            {run?.intent ?? "Show this run's changes"}
          </button>
        </p>
      )}
      {event.actor_kind === "claude" && !onRunClick && (
        <div className="run-note">
          {run ? (
            <>
              <p>
                <span className="run-label">Run:</span> {run.intent}
              </p>
              {run.summary ? <p className="run-summary">{run.summary}</p> : <p className="small">No summary yet.</p>}
            </>
          ) : (
            <p className="small">Made by Claude in a run.</p>
          )}
        </div>
      )}
      {sources.length > 0 && (
        <div className="sources">
          <p className="sources-title">Based on</p>
          {sources.map((capture) => (
            <CaptureView key={capture.id} capture={capture} ctx={ctx} />
          ))}
        </div>
      )}
      <RevertConflicts revert={revert} ctx={ctx} self={self} />
    </li>
  );
}

/**
 * Several card moves by one person in a row, as one entry: "Cobus moved 3 cards on the board", the
 * first two titles and "and 1 more". It has no Revert: each move is reverted from its own card's history.
 */
export function MovesEntry({
  entry,
  ctx,
  avatar = true,
}: {
  entry: Extract<FeedEntry, { kind: "moves" }>;
  ctx: DescribeContext;
  avatar?: boolean;
}) {
  const newest = entry.events[0];
  if (!newest) return null;
  const view = describeEvent(newest, ctx);
  const titles = entry.cards.flatMap((card) => {
    const title = ctx.titles[`${card.type}:${card.id}`];
    return title === undefined ? [] : [`“${title}”`];
  });
  const shown = titles.slice(0, 2);
  const more = entry.cards.length - shown.length;
  const listed = more > 0 ? `${shown.join(", ")} and ${more} more` : shown.join(" and ");
  return (
    <li className={`event event--${newest.actor_kind}${avatar ? " event--avatar" : ""}`}>
      {avatar && <ActorAvatar actor={eventActor(newest)} />}
      <div className="event-head">
        <span className="event-sentence">
          <span className={`badge badge--${newest.actor_kind}`}>{view.actor}</span> moved {entry.cards.length} cards on the board
        </span>
        <span className="event-meta">
          <TimeAgo ts={newest.ts} />
        </span>
      </div>
      {shown.length > 0 && <p className="event-detail">{listed}</p>}
    </li>
  );
}

interface ConflictGroup {
  event: PlannerEvent;
  fields: string[];
}

function groupConflicts(conflicts: readonly RevertConflictView[]): ConflictGroup[] {
  const groups = new Map<Id, ConflictGroup>();
  for (const conflict of conflicts) {
    const group = groups.get(conflict.later_event.id) ?? { event: conflict.later_event, fields: [] };
    const label = fieldLabel(conflict.field);
    if (!group.fields.includes(label)) group.fields.push(label);
    groups.set(conflict.later_event.id, group);
  }
  return [...groups.values()];
}

export interface Revert {
  busy: boolean;
  /** Later changes that touched the same fields, while asking for confirmation */
  conflicts: ConflictGroup[] | null;
  /** Extra titles for the items named in the conflicts */
  titles: Readonly<Record<string, string>> | null;
  start: () => void;
  confirm: () => void;
  cancel: () => void;
}

/**
 * Reverting an event or a run. A 409 revert_conflict keeps the later changes
 * so they can be shown with "Revert anyway", which sends confirm: true.
 */
export function useRevert(
  run: (confirm: boolean) => Promise<RevertResponse>,
  onReverted: () => void,
  conflictTitles?: () => Promise<Readonly<Record<string, string>>>,
): Revert {
  const [busy, setBusy] = useState(false);
  const [conflicts, setConflicts] = useState<ConflictGroup[] | null>(null);
  const [titles, setTitles] = useState<Readonly<Record<string, string>> | null>(null);

  const go = async (confirm: boolean) => {
    setBusy(true);
    try {
      const result = await run(confirm);
      setConflicts(null);
      showToast(
        result.reverted === 0
          ? "Nothing to revert: it was already undone."
          : `Reverted ${result.reverted === 1 ? "1 change" : `${result.reverted} changes`}.`,
      );
      store.pollNow();
      onReverted();
    } catch (err) {
      const found = revertConflicts(err);
      if (!found) {
        reportError(err);
        return;
      }
      if (conflictTitles) setTitles(await conflictTitles().catch(() => null));
      setConflicts(groupConflicts(found));
    } finally {
      setBusy(false);
    }
  };

  return {
    busy,
    conflicts,
    titles,
    start: () => void go(false),
    confirm: () => void go(true),
    cancel: () => setConflicts(null),
  };
}

export function RevertButton({
  revert,
  label,
  title,
  icon,
}: {
  revert: Revert;
  label: string;
  title: string;
  icon?: ReactNode;
}) {
  const busy = revert.busy && revert.conflicts === null;
  return (
    <button
      type="button"
      className="button button--small"
      title={title}
      disabled={revert.busy || revert.conflicts !== null}
      onClick={revert.start}
    >
      {!busy && icon}
      {busy ? "Reverting…" : label}
    </button>
  );
}

/** The later changes a revert would overwrite, with "Revert anyway" and Cancel. */
export function RevertConflicts({ revert, ctx, self = false }: { revert: Revert; ctx: DescribeContext; self?: boolean }) {
  if (!revert.conflicts) return null;
  const shown: DescribeContext = revert.titles ? { ...ctx, titles: { ...ctx.titles, ...revert.titles } } : ctx;
  return (
    <div className="conflict" role="alert">
      <p>
        <strong>Later changes touched the same fields.</strong> Reverting will overwrite them:
      </p>
      <ul>
        {revert.conflicts.map(({ event, fields }) => (
          <li key={event.id}>
            <EventSentence event={event} ctx={shown} self={self} /> <TimeAgo ts={event.ts} />
            <span className="conflict-fields"> ({fields.join(", ")})</span>
          </li>
        ))}
      </ul>
      <div className="button-row">
        <button type="button" className="button button--danger" disabled={revert.busy} onClick={revert.confirm}>
          {revert.busy ? "Reverting…" : "Revert anyway"}
        </button>
        <button type="button" className="button button--quiet" disabled={revert.busy} onClick={revert.cancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}
