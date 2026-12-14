// Opens the "What's new" window by itself when the person has not seen the
// newest entries. It asks the server once what they have seen, and waits while
// a sheet or the item panel is open. "Got it" and Escape tell the server the
// newest entry shown was seen; if that fails the window closes anyway and shows
// again next time.

import { useCallback, useEffect, useRef, useState } from "react";
import { WHATS_NEW, type WhatsNewEntry } from "../../shared/whats-new";
import { api } from "../api";
import { unseenEntries } from "../lib/whats-new";
import { WhatsNewDialog } from "./WhatsNewDialog";

interface Props {
  /** True while the capture sheet, the feedback sheet or the item panel is open. */
  blocked: boolean;
}

export function WhatsNewHost({ blocked }: Props) {
  const [seenId, setSeenId] = useState<string | null | undefined>(undefined);
  const [shown, setShown] = useState<readonly WhatsNewEntry[] | null>(null);
  const [finished, setFinished] = useState(false);
  const asked = useRef(false);

  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    void api
      .whatsNewSeen()
      .then((res) => setSeenId(res.seen_id))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (seenId === undefined || finished || shown !== null || blocked) return;
    const entries = unseenEntries(WHATS_NEW, seenId);
    if (entries.length > 0) setShown(entries);
  }, [seenId, finished, shown, blocked]);

  const close = useCallback(() => {
    const newest = shown?.[0];
    setShown(null);
    setFinished(true);
    if (newest) void api.markWhatsNewSeen(newest.id).catch(() => undefined);
  }, [shown]);

  return shown === null ? null : <WhatsNewDialog entries={shown} onClose={close} />;
}
