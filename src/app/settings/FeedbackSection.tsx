// Settings › Feedback: everything people have sent from the Feedback button,
// Mark done and Reopen, and Download feedback.md (the `new` items in a fixed
// format, to be saved in the repository for a Claude Code session).

import { useCallback, useEffect, useState } from "react";
import type { FeedbackItem } from "../../shared/api";
import type { FeedbackStatus } from "../../shared/types";
import { formatDateTime } from "../../shared/format";
import { api, errorMessage, feedbackAudioUrl } from "../api";
import { attempt, showToast } from "../toast";
import { SettingsCard } from "./SettingsCard";

const STATUS_LABEL: Record<FeedbackStatus, string> = {
  new: "New",
  in_repo: "Saved in the repo",
  done: "Done",
};

function body(item: FeedbackItem): string {
  if (item.text !== null && item.text.trim() !== "") return item.text;
  if (item.kind === "voice") {
    return item.transcript_status === "failed" ? "No transcript: transcription failed." : "Transcription in progress.";
  }
  return "";
}

function download(markdown: string): void {
  const url = URL.createObjectURL(new Blob([markdown], { type: "text/markdown" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "feedback.md";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function FeedbackSection() {
  const [items, setItems] = useState<FeedbackItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** The row whose "Mark done" is asking for a note, and the note so far */
  const [noting, setNoting] = useState<string | null>(null);
  const [note, setNote] = useState("");
  /** The text of the file that was downloaded and is waiting to be confirmed as saved */
  const [downloaded, setDownloaded] = useState<string | null>(null);
  const [exportMessage, setExportMessage] = useState<string | null>(null);

  const load = useCallback(() => {
    api.feedback().then(
      (response) => {
        setItems(response.feedback);
        setError(null);
      },
      (err: unknown) => setError(errorMessage(err)),
    );
  }, []);
  useEffect(load, [load]);

  // Voice notes are transcribed in the background; look again until they are.
  const waiting = items?.some((i) => i.kind === "voice" && i.transcript_status === "pending") ?? false;
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(load, 4000);
    return () => window.clearInterval(timer);
  }, [waiting, load]);

  const newCount = items?.filter((i) => i.status === "new").length ?? 0;

  const setStatus = async (item: FeedbackItem, status: FeedbackStatus, handledNote?: string) => {
    setBusy(true);
    const done = await attempt(() =>
      api.updateFeedback(item.id, handledNote === undefined ? { status } : { status, handled_note: handledNote }),
    );
    setBusy(false);
    if (done === undefined) return;
    setNoting(null);
    setNote("");
    load();
  };

  const downloadFile = async () => {
    setBusy(true);
    setExportMessage(null);
    const markdown = await attempt(() => api.exportFeedback(false));
    setBusy(false);
    if (markdown === undefined) return;
    if (markdown === "") {
      setExportMessage("There is no new feedback to download.");
      return;
    }
    download(markdown);
    setDownloaded(markdown);
  };

  const confirmSaved = async () => {
    if (downloaded === null) return;
    setBusy(true);
    // Only confirm when nothing new has arrived since the file was made.
    const current = await attempt(() => api.exportFeedback(false));
    if (current === undefined) {
      setBusy(false);
      return;
    }
    if (current !== downloaded) {
      setBusy(false);
      setDownloaded(null);
      setExportMessage("New feedback arrived after the file was made. Download it again so nothing is missed.");
      load();
      return;
    }
    const confirmed = await attempt(() => api.exportFeedback(true));
    setBusy(false);
    if (confirmed === undefined) return;
    setDownloaded(null);
    showToast("Feedback marked as saved in the repo");
    load();
  };

  return (
    <SettingsCard id="feedback" title="Feedback" description="What people have said about the planner.">
      <p className="help">
        Feedback left with the Feedback button. Download the new items as feedback.md and save it in the repository for a
        Claude Code session to work through.
      </p>
      {error && (
        <p className="notice notice--error" role="alert">
          {error}
        </p>
      )}
      {!error && items === null && <p className="muted">Loading the feedback…</p>}
      {items !== null && items.length === 0 && <p className="muted">No feedback has been left yet.</p>}
      {items !== null && items.length > 0 && (
        <ul className="feedback-list">
          {items.map((item) => (
            <li key={item.id} className="feedback-row" data-feedback-id={item.id}>
              <p className="feedback-meta muted small">
                <span className="initials" title="Left by">{item.author_initials}</span>
                <span>{formatDateTime(item.created_at)}</span>
                <span>{item.page}</span>
                <span className={`badge${item.status === "new" ? " badge--warning" : ""}`}>{STATUS_LABEL[item.status]}</span>
              </p>
              {item.audio_key !== null && (
                <audio controls preload="none" src={feedbackAudioUrl(item.id)}>
                  Your browser cannot play this recording.
                </audio>
              )}
              <p className="feedback-text">{body(item)}</p>
              {item.handled_note && <p className="muted small">Note: {item.handled_note}</p>}
              {noting === item.id ? (
                <div className="button-row">
                  <input
                    className="input"
                    aria-label="Note (optional)"
                    placeholder="Note (optional)"
                    maxLength={500}
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                  />
                  <button
                    type="button"
                    className="button button--small button--primary"
                    disabled={busy}
                    onClick={() => void setStatus(item, "done", note.trim() === "" ? undefined : note.trim())}
                  >
                    Mark done
                  </button>
                  <button type="button" className="button button--small button--quiet" onClick={() => setNoting(null)}>
                    Cancel
                  </button>
                </div>
              ) : (
                <div className="button-row">
                  {item.status !== "done" && (
                    <button
                      type="button"
                      className="button button--small"
                      disabled={busy}
                      onClick={() => {
                        setNoting(item.id);
                        setNote("");
                      }}
                    >
                      Mark done
                    </button>
                  )}
                  {item.status !== "new" && (
                    <button type="button" className="button button--small" disabled={busy} onClick={() => void setStatus(item, "new")}>
                      Reopen
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <div className="button-row">
        <button type="button" className="button" disabled={busy || newCount === 0} onClick={() => void downloadFile()}>
          Download feedback.md
        </button>
      </div>
      {exportMessage && <p className="muted" role="status">{exportMessage}</p>}
      {downloaded !== null && (
        <div className="notice" role="status">
          <p>
            feedback.md was downloaded. Save it in the repository as docs/feedback/inbox-&lt;date&gt;.md, then confirm here so
            these items are marked as saved.
          </p>
          <div className="button-row">
            <button type="button" className="button button--primary" disabled={busy} onClick={() => void confirmSaved()}>
              I have saved it in the repo
            </button>
          </div>
        </div>
      )}
    </SettingsCard>
  );
}
