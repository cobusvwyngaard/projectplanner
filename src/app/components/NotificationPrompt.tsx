// The in-app notification prompt: shown before the browser's own question,
// the first time someone else adds something while this device could be asked
// and has not been. "Turn on notifications" runs the same switch-on flow as
// Settings; "Not now" (or Escape, or the cross) is remembered on this device
// and the planner never asks again. Settings stays the way back.

import { useEffect, useRef, useState } from "react";
import type { PushStateResponse } from "../../shared/api";
import type { Id, User } from "../../shared/types";
import { api } from "../api";
import { useModalFocus } from "../hooks";
import { adderOfNewItem, mayAskForNotifications, pushSupported } from "../lib/push";
import { promptAnswered, rememberPromptAnswered, storedDeviceId, subscribeThisDevice } from "../push-device";
import { usePlanner } from "../store";
import { attempt, showToast } from "../toast";
import { BellIcon, CheckIcon, CloseIcon } from "./icons";
import { Avatar } from "./ui";

/** True when this browser can be asked and has not been asked in the prompt. */
function askable(): boolean {
  return pushSupported(window) && Notification.permission === "default" && !promptAnswered();
}

export function NotificationPrompt({ blocked }: { blocked: boolean }) {
  const notes = usePlanner((s) => s.notes);
  const tasks = usePlanner((s) => s.tasks);
  const users = usePlanner((s) => s.users);
  const me = usePlanner((s) => s.me);
  // What was on screen already: only what appears later counts as "someone added something".
  const known = useRef<ReadonlySet<Id> | null>(null);
  const [adderId, setAdderId] = useState<Id | null>(null);
  const [server, setServer] = useState<PushStateResponse | null>(null);
  const [answered, setAnswered] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!askable()) return;
    api.push().then(setServer, () => undefined);
  }, []);

  useEffect(() => {
    const before = known.current;
    known.current = new Set([...notes.keys(), ...tasks.keys()]);
    if (before === null || adderId !== null) return;
    setAdderId(adderOfNewItem(before, { notes, tasks }, me.id));
  }, [notes, tasks, me.id, adderId]);

  const adder = adderId === null ? undefined : users.get(adderId);
  const publicKey = server?.enabled === true ? server.public_key : null;
  const stored = storedDeviceId();
  const open =
    !blocked &&
    adder !== undefined &&
    !answered &&
    mayAskForNotifications({
      serverReady: publicKey !== null,
      supported: pushSupported(window),
      permission: pushSupported(window) ? Notification.permission : "denied",
      subscribed: stored !== null && (server?.devices.some((d) => d.id === stored) ?? false),
      answered: promptAnswered(),
    });

  const dismiss = () => {
    rememberPromptAnswered();
    setAnswered(true);
  };

  if (!open || adder === undefined || publicKey === null) return null;

  const turnOn = async () => {
    setBusy(true);
    const device = await attempt(() => subscribeThisDevice(publicKey));
    setBusy(false);
    dismiss();
    if (device) showToast("Notifications are on for this device.");
  };

  return <PromptSheet adder={adder} me={me} busy={busy} onTurnOn={() => void turnOn()} onDismiss={dismiss} />;
}

interface PromptSheetProps {
  adder: User;
  me: User;
  busy: boolean;
  onTurnOn: () => void;
  onDismiss: () => void;
}

function PromptSheet({ adder, me, busy, onTurnOn, onDismiss }: PromptSheetProps) {
  const dialogRef = useModalFocus(onDismiss);
  const name = adder.display_name;
  return (
    <div
      ref={dialogRef}
      tabIndex={-1}
      className="modal-backdrop sheet-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="prompt-title"
    >
      <div className="modal prompt-sheet">
        <button type="button" className="icon-button prompt-close" aria-label="Close" onClick={onDismiss}>
          <CloseIcon />
        </button>
        <div className="prompt-art" aria-hidden="true">
          <span className="prompt-bell">
            <BellIcon size={32} />
          </span>
          <Avatar user={adder} size="lg" decorative className="prompt-avatar prompt-avatar--adder" />
          <Avatar user={me} size="lg" decorative className="prompt-avatar prompt-avatar--me" />
        </div>
        <h2 id="prompt-title">Know when {name} adds something for you</h2>
        <p className="muted">You'll get one short message that says who did what, and opens it.</p>
        <div className="prompt-example" aria-label="An example notification">
          <span className="prompt-example-icon" aria-hidden="true" />
          <div>
            <p className="prompt-example-app">
              <span>Shared Planner · example</span>
              <span>now</span>
            </p>
            <p className="prompt-example-title">{name} added a task for you</p>
            <p className="prompt-example-body">The title of what they added</p>
          </div>
        </div>
        <ul className="prompt-points">
          <li>
            <CheckIcon size={18} className="prompt-yes" />
            <span>When {name} or Claude adds a task, note or project</span>
          </li>
          <li>
            <CheckIcon size={18} className="prompt-yes" />
            <span>When a voice note, email or text arrives in the Inbox</span>
          </li>
          <li>
            <CloseIcon size={18} className="prompt-no" />
            <span>Never for your own changes</span>
          </li>
        </ul>
        <div className="prompt-actions">
          <button type="button" className="button button--primary button--large" autoFocus disabled={busy} onClick={onTurnOn}>
            Turn on notifications
          </button>
          <button type="button" className="button button--large" disabled={busy} onClick={onDismiss}>
            Not now
          </button>
        </div>
        <p className="help prompt-foot">Your browser will ask next. You can change this in Settings.</p>
      </div>
    </div>
  );
}
