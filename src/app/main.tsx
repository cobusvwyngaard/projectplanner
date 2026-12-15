// Entry point: render the app behind the app lock. The planner loads (and its poller starts) only once the lock is open (src/app/lock/LockGate.tsx).

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { LockGate } from "./lock/LockGate";
import "./styles.css";

const root = document.getElementById("root");
if (root) {
  createRoot(root).render(
    <StrictMode>
      <LockGate>
        <App />
      </LockGate>
    </StrictMode>,
  );
}

// The service worker (static/sw.js) caches only hashed assets; the planner
// works without it, so a failed registration is not worth troubling anyone.
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => console.warn("The service worker was not registered."));
  });
}
