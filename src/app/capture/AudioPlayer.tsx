// Shared audio player for a capture's recording (Inbox and item history): a
// round play button, a seek bar with the time, and the audio element behind
// them. There is no audio data to draw a waveform from, so the bar is plain.

import { useRef, useState, type CSSProperties } from "react";
import type { Id } from "../../shared/types";
import { captureAudioUrl } from "../api";
import { PauseIcon, PlayIcon } from "../components/icons";

/** Seconds as m:ss. */
function clock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 60)}:${(whole % 60).toString().padStart(2, "0")}`;
}

export function CaptureAudio({ captureId, durationS = null }: { captureId: Id; durationS?: number | null }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  // The recording's length is known from the capture before the audio loads.
  const [length, setLength] = useState<number | null>(durationS);
  const [failed, setFailed] = useState(false);

  const toggle = () => {
    const el = audio.current;
    if (!el) return;
    if (el.paused) {
      setFailed(false);
      // A play() that is interrupted (paused again straight away) rejects; the state follows the audio's own events.
      void el.play().catch(() => undefined);
    } else {
      el.pause();
    }
  };

  const max = length ?? 0;
  const shown = current > 0 || playing ? current : (length ?? 0);
  const filled: CSSProperties & { "--played": string } = { "--played": `${max > 0 ? Math.min(100, (current / max) * 100) : 0}%` };

  return (
    <div className="player">
      <audio
        ref={audio}
        preload="none"
        src={captureAudioUrl(captureId)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrent(0);
        }}
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          if (Number.isFinite(e.currentTarget.duration)) setLength(e.currentTarget.duration);
        }}
        onError={() => {
          setPlaying(false);
          setFailed(true);
        }}
      />
      <button type="button" className="player-button" aria-label={playing ? "Pause" : "Play"} onClick={toggle}>
        {playing ? <PauseIcon size={20} /> : <PlayIcon size={20} />}
      </button>
      <input
        type="range"
        className="player-seek"
        style={filled}
        aria-label="Position in the recording"
        aria-valuetext={`${clock(current)} of ${clock(max)}`}
        min={0}
        max={max}
        step={0.1}
        value={Math.min(current, max)}
        disabled={max === 0}
        onChange={(e) => {
          const at = Number(e.target.value);
          setCurrent(at);
          if (audio.current) audio.current.currentTime = at;
        }}
      />
      <span className="player-time">{clock(shown)}</span>
      {failed && (
        <span className="player-error" role="alert">
          This recording could not be played.
        </span>
      )}
    </div>
  );
}
