// The text of feedback.md: one section per item, oldest first, in a fixed
// format that a Claude Code session can read and tick items off in.

import type { FeedbackItem } from "../../shared/api";
import { formatDay } from "../../shared/format";

function body(item: FeedbackItem): string {
  const text = item.text?.trim() ?? "";
  if (text !== "") return text;
  if (item.kind === "voice") {
    return item.transcript_status === "failed"
      ? "(voice note, transcription failed)"
      : "(voice note, transcription pending)";
  }
  return "";
}

function section(item: FeedbackItem): string {
  return [
    `## FB-${item.id} · ${formatDay(item.created_at)} · ${item.author_initials} · ${item.page}`,
    "Status: new",
    body(item),
    `Audio: ${item.audio_key === null ? "no" : "yes"}`,
    "",
  ].join("\n");
}

/** The sections, each followed by a blank line; empty when there is nothing to export. */
export function renderFeedbackExport(items: readonly FeedbackItem[]): string {
  return items.map(section).join("\n");
}
