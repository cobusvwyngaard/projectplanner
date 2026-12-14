// One transcription attempt for a voice feedback note. Safe to call from
// waitUntil and from the cron. It uses the same transcriber and the same
// lease and backoff rules as captures, but writes to `feedback`.

import { transcriberFor } from "../captures/transcriber";
import type { AppEnv } from "../env";
import { readSettings } from "../settings";
import { acquire, backoff, recordTranscription } from "./store";

const MAX_ATTEMPTS = 5;

export async function transcribeFeedback(
  env: Pick<AppEnv, "DB" | "AUDIO" | "ELEVENLABS_API_KEY" | "TRANSCRIBER">,
  id: string,
  now: Date = new Date(),
): Promise<void> {
  const db = env.DB;
  try {
    const row = await db
      .prepare(`SELECT audio_key, audio_mime, transcript_status FROM feedback WHERE id = ?`)
      .bind(id)
      .first<{ audio_key: string | null; audio_mime: string | null; transcript_status: string }>();
    if (!row || row.transcript_status === "done" || row.transcript_status === "none") return;
    if (!(await acquire(db, id, now))) return;

    const object = row.audio_key === null ? null : await env.AUDIO.get(row.audio_key);
    if (!object || row.audio_key === null) {
      await recordTranscription(db, id, "failed", null);
      return;
    }

    const attempts = await db
      .prepare(`SELECT transcribe_attempts FROM feedback WHERE id = ?`)
      .bind(id)
      .first<{ transcribe_attempts: number }>();
    const mime = row.audio_mime ?? object.httpMetadata?.contentType ?? "application/octet-stream";
    const settings = await readSettings(db);
    const result = await transcriberFor(env).transcribe({
      audio: new Blob([await object.arrayBuffer()], { type: mime }),
      mime,
      filename: row.audio_key.split("/").pop() ?? `${id}.bin`,
      keyterms: settings.stt_keyterms_enabled ? settings.stt_keyterms : [],
    });

    if (result.ok) {
      await recordTranscription(db, id, "done", result.text);
      return;
    }
    if (result.kind === "auth" || result.kind === "rejected") {
      await recordTranscription(db, id, "failed", null);
      return;
    }
    // rate_limited or retryable: try again later, up to the attempt limit.
    const used = attempts?.transcribe_attempts ?? 1;
    await recordTranscription(db, id, used >= MAX_ATTEMPTS ? "failed" : "pending", null);
    await backoff(db, id, new Date(now.getTime() + 10 * 60_000 * Math.pow(2, used - 1)));
  } catch (err) {
    console.error(`transcribeFeedback ${id} failed: ${err instanceof Error ? err.name : "error"}`);
  }
}
