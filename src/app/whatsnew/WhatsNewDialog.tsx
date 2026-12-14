// The "What's new" window: the release notes in src/shared/whats-new.ts, newest
// first. A native <dialog> opened with showModal, so focus stays inside it,
// Escape closes it and focus goes back to where it was. On a phone it is a
// sheet at the foot of the screen.

import { useEffect, useId, useRef } from "react";
import { formatDate } from "../../shared/format";
import type { WhatsNewEntry } from "../../shared/whats-new";

interface Props {
  entries: readonly WhatsNewEntry[];
  /** Called once, however the window was closed ("Got it" or Escape). */
  onClose: () => void;
}

export function WhatsNewDialog({ entries, onClose }: Props) {
  const frame = useRef<HTMLDialogElement>(null);
  const headingId = useId();

  // Always call the latest onClose; the window itself is opened once, on mount.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    const dialog = frame.current;
    if (!dialog) return;
    const closed = () => closeRef.current();
    dialog.addEventListener("close", closed);
    dialog.showModal();
    return () => dialog.removeEventListener("close", closed);
  }, []);

  return (
    <dialog ref={frame} className="modal whats-new" aria-labelledby={headingId}>
      <header className="modal-head">
        <h2 id={headingId}>What's new</h2>
      </header>
      <div className="whats-new-entries">
        {entries.map((entry) => (
          <section key={entry.id} className="whats-new-entry" aria-label={entry.title}>
            <h3>
              {entry.title} <span className="muted small">{formatDate(entry.date)}</span>
            </h3>
            <ul>
              {entry.points.map((point) => (
                <li key={point}>{point}</li>
              ))}
            </ul>
          </section>
        ))}
      </div>
      <div className="button-row">
        <button type="button" className="button button--primary" onClick={() => frame.current?.close()}>
          Got it
        </button>
      </div>
    </dialog>
  );
}
