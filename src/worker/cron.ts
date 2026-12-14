// The scheduled handler (wrangler.jsonc: every 10 minutes).

import { purgeExpired } from "./oauth/kv";
import { transcribeCapture } from "./captures/transcribe";
import { transcribeFeedback } from "./feedback/transcribe";
import { readEmail } from "./email/read";
import { closeExpiredRuns } from "./mcp/runs";
import type { AppEnv } from "./env";

/** Housekeeping run by the cron trigger: expired OAuth records, transcription retries, expired Claude runs. */
export async function runScheduled(
  env: Pick<AppEnv, "DB" | "AUDIO" | "ELEVENLABS_API_KEY" | "TRANSCRIBER">,
  now: Date = new Date(),
): Promise<void> {
  await purgeExpired(env.DB);
  await retryTranscriptions(env, now);
  await retryFeedbackTranscriptions(env, now);
  await closeExpiredRuns(env, now);
}

/** Voice feedback is transcribed again with the same lease and limits as captures. */
async function retryFeedbackTranscriptions(env: Pick<AppEnv, "DB" | "AUDIO" | "ELEVENLABS_API_KEY" | "TRANSCRIBER">, now: Date): Promise<void> {
  const { results } = await env.DB
    .prepare(
      `SELECT id FROM feedback
       WHERE transcript_status IN ('pending','failed')
         AND transcribe_attempts < 5
         AND (transcribe_next_at IS NULL OR transcribe_next_at <= ?)
       ORDER BY created_at ASC, id ASC
       LIMIT 5`,
    )
    .bind(now.toISOString())
    .all<{ id: string }>();
  for (const r of results) await transcribeFeedback(env, r.id, now);
}

async function retryTranscriptions(env: Pick<AppEnv, "DB" | "AUDIO" | "ELEVENLABS_API_KEY" | "TRANSCRIBER">, now: Date): Promise<void> {
  const nowIso = now.toISOString();
  const { results } = await env.DB
    .prepare(
      `SELECT id, kind FROM captures
       WHERE transcript_status IN ('pending','failed')
         AND transcribe_attempts < 5
         AND (transcribe_next_at IS NULL OR transcribe_next_at <= ?)
       ORDER BY created_at ASC, id ASC
       LIMIT 5`,
    )
    .bind(nowIso)
    .all<{ id: string; kind: string }>();
  for (const r of results) {
    try {
      if (r.kind === "email") await readEmail(env, r.id, now);
      else await transcribeCapture(env, r.id, now);
    } catch (err) {
      const e = err instanceof Error ? err : new Error(String(err));
      console.error(`retryTranscriptions ${r.id} failed: ${e.name}: ${e.message}`);
    }
  }
}