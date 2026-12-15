// The app lock's code screen: shown at every open of the app, after the phrase
// sign-in and before any planner content (see LockGate.tsx). The code is
// checked by the server; it is never kept here beyond the field's value.

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError, api } from "../api";
import { AlertIcon, EyeIcon, LogoMark } from "../components/icons";

const WAIT_FALLBACK_SECONDS = 60;

/** "Too many tries. Wait a minute." for up to a minute, otherwise the minutes. */
function throttledMessage(seconds: number): string {
  if (seconds <= 60) return "Too many tries. Wait a minute.";
  return `Too many tries. Wait ${Math.ceil(seconds / 60)} minutes.`;
}

interface LockScreenProps {
  /** True when the lock could not be checked: no code field, only Try again. */
  unavailable: boolean;
  onUnlocked: () => void;
  onRetry: () => void;
}

export function LockScreen({ unavailable, onUnlocked, onRetry }: LockScreenProps) {
  const [code, setCode] = useState("");
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Seconds left to wait after a 429, counted down here; null when not throttled.
  const [wait, setWait] = useState<number | null>(null);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!unavailable) field.current?.focus();
  }, [unavailable]);

  useEffect(() => {
    if (wait === null) return;
    if (wait <= 0) {
      setWait(null);
      setError(null);
      field.current?.focus();
      return;
    }
    const timer = window.setTimeout(() => setWait(wait - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);

  const throttled = wait !== null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || throttled || code === "") return;
    setBusy(true);
    setError(null);
    try {
      await api.unlock(code);
      onUnlocked();
    } catch (err) {
      setCode("");
      if (err instanceof ApiError && err.status === 429) {
        const seconds = err.retryAfter ?? WAIT_FALLBACK_SECONDS;
        setError(throttledMessage(seconds));
        setWait(seconds);
      } else if (err instanceof ApiError && err.status === 400) {
        setError("That code is not right. Please try again.");
      } else {
        setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
      }
      field.current?.focus();
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="lock-screen" aria-labelledby="lock-title">
      <div className="lock-head">
        <LogoMark size={52} />
        <h1 id="lock-title">Shared Planner</h1>
      </div>
      {unavailable ? (
        <div className="lock-card">
          <p className="lock-banner" role="alert">
            <AlertIcon size={18} />
            <span>The planner could not check the lock. Check your connection and try again.</span>
          </p>
          <button type="button" className="button button--primary button--large button--block" onClick={onRetry}>
            Try again
          </button>
        </div>
      ) : (
        <form className="lock-card" onSubmit={(e) => void submit(e)} noValidate>
          {error !== null && (
            <p className="lock-banner" role="alert">
              <AlertIcon size={18} />
              <span>{error}</span>
            </p>
          )}
          <div className="field">
            <label className="field-label" htmlFor="lock-code">
              Enter your code
            </label>
            <div className="lock-row">
              <input
                id="lock-code"
                ref={field}
                className="input lock-input"
                type={shown ? "text" : "password"}
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={12}
                value={code}
                aria-invalid={error !== null}
                aria-describedby={wait !== null ? "lock-wait" : undefined}
                readOnly={busy}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
              />
              <button
                type="button"
                className="button lock-toggle"
                aria-pressed={shown}
                aria-label={shown ? "Hide code" : "Show code"}
                onClick={() => setShown((s) => !s)}
              >
                <EyeIcon size={18} />
                <span>{shown ? "Hide" : "Show"}</span>
              </button>
            </div>
            {wait !== null && (
              <p id="lock-wait" className="field-status muted" role="status">
                You can try again in {wait} {wait === 1 ? "second" : "seconds"}.
              </p>
            )}
          </div>
          <button
            type="submit"
            className="button button--primary button--large button--block"
            disabled={busy || throttled || code === ""}
          >
            {busy ? "Checking…" : "Unlock"}
          </button>
        </form>
      )}
    </main>
  );
}
