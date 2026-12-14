// R2 key construction for feedback audio, under its own prefix so it never
// mixes with capture audio.

import { extensionForMime } from "../captures/storage";

/** Build the R2 key for a feedback note: feedback/<yyyy>/<mm>/<id>.<ext> (UTC). */
export function feedbackKey(id: string, mime: string, now: Date = new Date()): string {
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
  return `feedback/${yyyy}/${mm}/${id}.${extensionForMime(mime)}`;
}
