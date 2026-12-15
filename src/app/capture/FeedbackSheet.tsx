// The feedback sheet: type, record or upload feedback on the planner itself.
// It is a sibling of the capture sheet, but feedback goes to its own list in
// Settings, never to the Inbox. The page the person was on (a route such as
// /board, never an item) is sent with it.

import { useCallback, useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { api, errorMessage } from "../api";
import { BackIcon, CloseIcon } from "../components/icons";
import { useModalFocus } from "../hooks";
import { showToast } from "../toast";

interface Props {
  /** The route the person is on, such as /board */
  page: string;
  onClose: () => void;
  /** Close this sheet and go back to the capture sheet. */
  onBack: () => void;
}

type Mode = "text" | "record" | "upload";

const MIC_ERROR = "Microphone not available. You can still upload a recording or type your feedback.";

function extensionFor(mime: string): string {
  const base = mime.split(";")[0]?.trim().toLowerCase() ?? "";
  if (base === "audio/mp4" || base === "video/mp4") return "m4a";
  if (base === "audio/ogg") return "ogg";
  if (base === "audio/wav" || base === "audio/wave") return "wav";
  return "webm";
}

function formatDuration(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${Math.floor(seconds % 60).toString().padStart(2, "0")}`;
}

export function FeedbackSheet({ page, onClose, onBack }: Props) {
  const textId = useId();
  const [mode, setMode] = useState<Mode>("text");
  const [text, setText] = useState("");
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [recorded, setRecorded] = useState<File | null>(null);
  const [chosen, setChosen] = useState<File | null>(null);
  const [micError, setMicError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // Escape closes the sheet, unless there is typing in it that would be lost.
  const dialogRef = useModalFocus(() => {
    if (text.trim() === "" && !recording) onClose();
  });

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef(0);
  const discardRef = useRef(false);

  const stopTracks = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  // Closing the sheet drops an unfinished recording.
  useEffect(
    () => () => {
      discardRef.current = true;
      if (recorderRef.current && recorderRef.current.state === "recording") recorderRef.current.stop();
      stopTracks();
    },
    [stopTracks],
  );

  const startRecording = async () => {
    setMicError(null);
    setRecorded(null);
    setError(null);
    chunksRef.current = [];
    discardRef.current = false;
    if (!navigator.mediaDevices?.getUserMedia) {
      setMicError(MIC_ERROR);
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setMicError(MIC_ERROR);
      return;
    }
    streamRef.current = stream;
    const mimeType = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find((t) => {
      try {
        return MediaRecorder.isTypeSupported(t);
      } catch {
        return false;
      }
    });
    let recorder: MediaRecorder;
    try {
      recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
    } catch {
      setMicError(MIC_ERROR);
      stopTracks();
      return;
    }
    recorderRef.current = recorder;
    recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
    };
    recorder.onstop = () => {
      stopTracks();
      setRecording(false);
      if (discardRef.current) return;
      const type = mimeType ?? recorder.mimeType ?? "audio/webm";
      setRecorded(new File(chunksRef.current, `feedback.${extensionFor(type)}`, { type }));
    };
    startedAtRef.current = Date.now();
    recorder.start(250);
    setRecording(true);
    setElapsed(0);
    timerRef.current = window.setInterval(() => setElapsed(Math.floor((Date.now() - startedAtRef.current) / 1000)), 250);
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state === "recording") recorderRef.current.stop();
  };

  const onFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    setChosen(e.target.files?.[0] ?? null);
    setError(null);
  };

  const audio = mode === "record" ? recorded : mode === "upload" ? chosen : null;
  const ready = mode === "text" ? text.trim() !== "" : audio !== null;

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!ready || sending) return;
    setSending(true);
    setError(null);
    setProgress(0);
    try {
      if (mode === "text") await api.createFeedbackText(text.trim(), page);
      else if (audio) await api.createFeedbackVoice(audio, page, setProgress);
      showToast("Thank you. Your feedback was sent.");
      onClose();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSending(false);
    }
  };

  return (
    <div ref={dialogRef} tabIndex={-1} className="modal-backdrop sheet-backdrop" role="dialog" aria-modal="true" aria-label="Feedback">
      <div className="modal capture-sheet feedback-sheet">
        <header className="modal-head">
          <button type="button" className="icon-button" aria-label="Back to Capture" disabled={recording} onClick={onBack}>
            <BackIcon />
          </button>
          <h2>Feedback</h2>
          <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
            <CloseIcon />
          </button>
        </header>

        <div className="segmented" role="tablist" aria-label="Feedback mode">
          <button type="button" className="segment" aria-pressed={mode === "text"} disabled={recording} onClick={() => setMode("text")}>
            Type
          </button>
          <button type="button" className="segment" aria-pressed={mode === "record"} disabled={recording} onClick={() => setMode("record")}>
            Record
          </button>
          <button type="button" className="segment" aria-pressed={mode === "upload"} disabled={recording} onClick={() => setMode("upload")}>
            Upload
          </button>
        </div>

        <form onSubmit={(e) => void send(e)}>
          {mode === "text" && (
            <div className="field">
              <label className="field-label" htmlFor={textId}>
                Your feedback
              </label>
              <textarea
                id={textId}
                className="input textarea"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Type your feedback…"
                rows={6}
              />
            </div>
          )}

          {mode === "record" && (
            <div className="capture-record">
              {micError && <p className="notice notice--error" role="alert">{micError}</p>}
              {recording && (
                <>
                  <div className="record-timer" aria-live="polite">{formatDuration(elapsed)}</div>
                  <button type="button" className="button button--primary" onClick={stopRecording}>
                    Stop recording
                  </button>
                </>
              )}
              {!recording && recorded === null && !micError && (
                <button type="button" className="button button--primary" onClick={() => void startRecording()}>
                  Start recording
                </button>
              )}
              {!recording && recorded !== null && (
                <p className="muted">
                  Recording ready.{" "}
                  <button type="button" className="link-button" onClick={() => void startRecording()}>
                    Record again
                  </button>
                </p>
              )}
            </div>
          )}

          {mode === "upload" && (
            <div className="capture-upload">
              <label className="button">
                Choose audio file
                <input type="file" accept="audio/*" hidden onChange={onFileChange} />
              </label>
              {chosen && <p>{chosen.name}</p>}
            </div>
          )}

          {sending && audio !== null && (
            <div className="progress" aria-label="Upload progress">
              <div className="progress-bar" style={{ width: `${progress}%` }} />
            </div>
          )}
          {error && <p className="notice notice--error" role="alert">{error}</p>}

          <p className="help">Tell us what works, what does not and what is missing. It is kept for the people who build the planner.</p>

          <button type="submit" className="button button--primary button--large button--block" disabled={!ready || sending || recording}>
            {sending ? "Sending…" : "Send feedback"}
          </button>
        </form>
      </div>
    </div>
  );
}
