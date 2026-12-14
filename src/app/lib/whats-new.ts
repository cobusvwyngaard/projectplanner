// Which "What's new" entries a person should be shown (src/shared/whats-new.ts).

import type { WhatsNewEntry } from "../../shared/whats-new";

/** The most entries shown on opening, so a long absence is not a wall of text. */
export const MAX_UNSEEN = 3;

/**
 * The entries to show on opening, newest first. With nothing seen yet only the
 * newest entry is shown (a new person does not need the whole history).
 * Otherwise every entry above the last seen one in the list (newest first), at
 * most `limit`. An id that is not in the list counts as never seen.
 */
export function unseenEntries(
  entries: readonly WhatsNewEntry[],
  lastSeenId: string | null,
  limit: number = MAX_UNSEEN,
): readonly WhatsNewEntry[] {
  const position = lastSeenId === null ? -1 : entries.findIndex((entry) => entry.id === lastSeenId);
  if (position === -1) return entries.slice(0, 1);
  return entries.slice(0, Math.min(position, limit));
}
