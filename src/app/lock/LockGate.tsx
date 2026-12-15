// The app lock's gate: nothing of the planner loads or renders until the lock
// is open. Whether it is open lives in memory only (React state), never in
// localStorage, sessionStorage or a cookie, so every reload, new tab and
// reopened home-screen app asks for the code again (docs/architecture.md
// "App lock"). The planner data is fetched only after the lock opens, and the
// Lock button stops it again.

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "../api";
import { LogoMark } from "../components/icons";
import { store } from "../store";
import { LockScreen } from "./LockScreen";

type Phase = "checking" | "failed" | "locked" | "open";

interface LockControls {
  /** True when the app lock is on, so the Lock button is worth showing. */
  enabled: boolean;
  /** Lock the app again straight away. */
  lockNow: () => void;
}

const LockContext = createContext<LockControls>({ enabled: false, lockNow: () => undefined });

export function useLock(): LockControls {
  return useContext(LockContext);
}

export function LockGate({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<Phase>("checking");
  const [enabled, setEnabled] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // Start the planner only once the lock is open, never behind the lock screen.
  const open = useCallback(() => {
    setPhase("open");
    void store.start();
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .lockStatus()
      .then(({ enabled: on }) => {
        if (cancelled) return;
        setEnabled(on);
        if (on) setPhase("locked");
        else open();
      })
      .catch(() => {
        if (!cancelled) setPhase("failed");
      });
    return () => {
      cancelled = true;
    };
  }, [attempt, open]);

  const lockNow = useCallback(() => {
    store.stop();
    setPhase("locked");
  }, []);

  const controls = useMemo<LockControls>(() => ({ enabled, lockNow }), [enabled, lockNow]);

  if (phase === "checking") {
    return (
      <div className="splash" role="status">
        <LogoMark size={44} />
        <p>Loading the planner…</p>
      </div>
    );
  }
  if (phase === "failed" || phase === "locked") {
    return (
      <LockScreen
        unavailable={phase === "failed"}
        onUnlocked={open}
        onRetry={() => {
          setPhase("checking");
          setAttempt((n) => n + 1);
        }}
      />
    );
  }
  return <LockContext.Provider value={controls}>{children}</LockContext.Provider>;
}
