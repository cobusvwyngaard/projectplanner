// The only code that writes the whats_new_seen table: the newest "What's new"
// entry each person has seen. It is a per-person marker, not board data, so it
// is written here, outside mutate() and without events, like push_devices.

import type { Id } from "../../shared/types";
import { WHATS_NEW } from "../../shared/whats-new";
import { iso } from "../lib/time";

/** True when `id` is the id of an entry in the release notes. */
export function isEntryId(id: string): boolean {
  return WHATS_NEW.some((entry) => entry.id === id);
}

/** The id this person has seen up to, or null if they have seen none. */
export async function getSeenId(db: D1Database, userId: Id): Promise<string | null> {
  const row = await db
    .prepare(`SELECT entry_id FROM whats_new_seen WHERE user_id = ?`)
    .bind(userId)
    .first<{ entry_id: string }>();
  return row?.entry_id ?? null;
}

/**
 * Remember that this person has seen `entryId` (already checked against the
 * release notes). The marker never moves backwards: an entry that is not newer
 * than the stored one (the list is newest first, so a smaller position) leaves
 * it as it is. Returns the id that is stored afterwards.
 */
export async function markSeen(db: D1Database, userId: Id, entryId: string, now: Date = new Date()): Promise<string> {
  const stored = await getSeenId(db, userId);
  const storedPosition = stored === null ? -1 : WHATS_NEW.findIndex((entry) => entry.id === stored);
  const newPosition = WHATS_NEW.findIndex((entry) => entry.id === entryId);
  if (storedPosition !== -1 && storedPosition <= newPosition) return stored ?? entryId;
  await db
    .prepare(
      `INSERT INTO whats_new_seen (user_id, entry_id, seen_at) VALUES (?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET entry_id = excluded.entry_id, seen_at = excluded.seen_at`,
    )
    .bind(userId, entryId, iso(now))
    .run();
  return entryId;
}
