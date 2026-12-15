// Pure helpers for Settings › Notifications: what a device is called, the key
// the browser subscribes with, and whether the browser can do push at all.

import type { PushDeviceClass } from "../../shared/api";
import type { Id } from "../../shared/types";
import type { PlannerState } from "./state";

/** Where this browser remembers which of the person's devices it is. */
export const PUSH_DEVICE_KEY = "planner.push.device";

/** Where this browser remembers that the in-app notification prompt was answered ("Not now" or "Turn on"). */
export const PUSH_PROMPT_KEY = "planner.push.prompt";

const DEVICE_NAMES: Readonly<Record<PushDeviceClass, string>> = {
  ios: "iPhone or iPad",
  android: "Android phone or tablet",
  desktop: "Computer",
  other: "Other device",
};

export function deviceName(deviceClass: PushDeviceClass): string {
  return DEVICE_NAMES[deviceClass];
}

/** The server's VAPID public key (base64url) as the bytes `PushManager.subscribe` wants. */
export function applicationServerKey(publicKey: string): Uint8Array<ArrayBuffer> {
  const padded = publicKey.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(publicKey.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

/** True when this browser has service workers, push and notifications. */
export function pushSupported(scope: { navigator: object; PushManager?: unknown; Notification?: unknown }): boolean {
  return "serviceWorker" in scope.navigator && scope.PushManager !== undefined && scope.Notification !== undefined;
}

/** The text of a failed attempt to switch notifications on, for the permission states a browser can be in. */
export function permissionProblem(permission: NotificationPermission): string | null {
  if (permission === "granted") return null;
  if (permission === "denied") {
    return "Notifications are blocked for the planner in this browser. Allow them in the browser's site settings, then try again.";
  }
  return "The browser did not give permission for notifications.";
}

/** What decides whether the in-app notification prompt may be shown. */
export interface PromptFacts {
  /** The server has push keys */
  serverReady: boolean;
  /** The browser has service workers, push and notifications */
  supported: boolean;
  permission: NotificationPermission;
  /** This device is already registered for notifications */
  subscribed: boolean;
  /** "Not now" or "Turn on" was chosen on this device before */
  answered: boolean;
}

/** The prompt is for a device that can be asked, has not been asked and is not already subscribed. */
export function mayAskForNotifications(facts: PromptFacts): boolean {
  return facts.serverReady && facts.supported && facts.permission === "default" && !facts.subscribed && !facts.answered;
}

/**
 * The first person other than `me` who created a note or task that is not in
 * `known` yet (what the person already had on screen), or null.
 */
export function adderOfNewItem(known: ReadonlySet<Id>, state: Pick<PlannerState, "notes" | "tasks">, me: Id): Id | null {
  for (const item of [...state.notes.values(), ...state.tasks.values()]) {
    if (known.has(item.id)) continue;
    const by = item.prov?.created_by;
    if (by?.kind === "human" && by.user_id !== null && by.user_id !== me) return by.user_id;
  }
  return null;
}
