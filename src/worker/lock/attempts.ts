// The app lock's code check and its throttle (docs/architecture.md "App lock").
// The code is the optional secret APP_LOCK_CODE: 3 to 12 digits. It is never
// logged, returned or stored; lock_attempts holds only a count and a time.
//
// Per signed-in person: after 5 consecutive wrong codes every attempt is
// refused for 60 seconds, doubling on each further round of 5 up to 15
// minutes. An attempt is counted BEFORE the code is compared, in one atomic
// upsert that refuses while the person is locked out, so concurrent guesses
// never get more than 5 comparisons per round. A right code clears the row.
// lock_attempts is written only here, outside mutate() and without events,
// like whats_new_seen and push_devices.

import type { Id } from "../../shared/types";
import { iso } from "../lib/time";

export const MAX_FAILURES = 5;
export const FIRST_WAIT_SECONDS = 60;
export const MAX_WAIT_SECONDS = 15 * 60;

const CODE_RE = /^\d{3,12}$/;

/** True when the secret is set and is 3 to 12 digits. */
export function lockEnabled(secret: string | undefined): secret is string {
  return secret !== undefined && CODE_RE.test(secret);
}

async function sha256(text: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

/** Compare two strings in constant time by comparing their SHA-256 digests. */
export async function codeMatches(secret: string, guess: string): Promise<boolean> {
  const [a, b] = await Promise.all([sha256(secret), sha256(guess)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

/** The outcome of counting an attempt: `wait` is the seconds to wait, or 0 when it may go on. */
export interface Attempt {
  allowed: boolean;
  /** Seconds the person must wait; 0 when not locked out */
  wait: number;
}

function secondsUntil(lockedUntil: string, now: Date): number {
  return Math.max(1, Math.ceil((Date.parse(lockedUntil) - now.getTime()) / 1000));
}

/** Count an attempt before the code is compared. Not allowed, and not counted, while locked out. */
export async function beginAttempt(db: D1Database, userId: Id, now: Date = new Date()): Promise<Attempt> {
  const nowIso = iso(now);
  // In an upsert's SET clause a column name means the value before the update.
  const row = await db
    .prepare(
      `INSERT INTO lock_attempts (user_id, failures, locked_until) VALUES (?1, 1, NULL)
       ON CONFLICT (user_id) DO UPDATE SET
         failures = failures + 1,
         locked_until = CASE
           WHEN (failures + 1) % ?3 = 0
           THEN strftime('%Y-%m-%dT%H:%M:%fZ', ?2,
                  '+' || min(?5, ?4 * (1 << min((failures + 1) / ?3 - 1, 10))) || ' seconds')
           ELSE NULL
         END
       WHERE locked_until IS NULL OR locked_until <= ?2
       RETURNING 1 AS counted`,
    )
    .bind(userId, nowIso, MAX_FAILURES, FIRST_WAIT_SECONDS, MAX_WAIT_SECONDS)
    .first<{ counted: number }>();
  if (row) return { allowed: true, wait: 0 };
  return { allowed: false, wait: await waitSeconds(db, userId, now) };
}

/** Seconds this person still has to wait, or 0. */
export async function waitSeconds(db: D1Database, userId: Id, now: Date = new Date()): Promise<number> {
  const row = await db
    .prepare(`SELECT locked_until FROM lock_attempts WHERE user_id = ?`)
    .bind(userId)
    .first<{ locked_until: string | null }>();
  if (!row?.locked_until || row.locked_until <= iso(now)) return 0;
  return secondsUntil(row.locked_until, now);
}

/** The code was right: forget this person's failures. */
export async function recordSuccess(db: D1Database, userId: Id): Promise<void> {
  await db.prepare(`DELETE FROM lock_attempts WHERE user_id = ?`).bind(userId).run();
}
