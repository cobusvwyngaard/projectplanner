// This browser's push device: which of the person's registered devices it is,
// the switch-on flow Settings and the in-app prompt share, and whether the
// prompt was answered here. Nothing is sent from here; the server sends.

import type { PushDeviceInfo } from "../shared/api";
import { api } from "./api";
import { PUSH_DEVICE_KEY, PUSH_PROMPT_KEY, applicationServerKey, permissionProblem } from "./lib/push";
import { showToast } from "./toast";

/** The id this browser stored when it registered, if any. */
export function storedDeviceId(): string | null {
  try {
    return window.localStorage.getItem(PUSH_DEVICE_KEY);
  } catch {
    return null;
  }
}

export function storeDeviceId(id: string | null): void {
  try {
    if (id === null) window.localStorage.removeItem(PUSH_DEVICE_KEY);
    else window.localStorage.setItem(PUSH_DEVICE_KEY, id);
  } catch {
    // Storage is blocked: the switch then shows off after a reload, and the device can be removed from the list.
  }
}

/** True once "Not now" or "Turn on" was chosen in the prompt on this device. */
export function promptAnswered(): boolean {
  try {
    return window.localStorage.getItem(PUSH_PROMPT_KEY) !== null;
  } catch {
    // Storage is blocked: the prompt remembers the answer for this visit only.
    return false;
  }
}

export function rememberPromptAnswered(): void {
  try {
    window.localStorage.setItem(PUSH_PROMPT_KEY, "answered");
  } catch {
    // Storage is blocked: the prompt can come back after a reload, and Settings stays the way in.
  }
}

/**
 * Ask the browser for permission, subscribe this device and register it with
 * the planner. Returns the registered device, or null when permission was not
 * given (the reason is shown as a toast) or the browser's subscription was
 * incomplete.
 */
export async function subscribeThisDevice(publicKey: string): Promise<PushDeviceInfo | null> {
  const permission = await Notification.requestPermission();
  const problem = permissionProblem(permission);
  if (problem) {
    showToast(problem, "error");
    return null;
  }
  const registration = await navigator.serviceWorker.ready;
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: applicationServerKey(publicKey) }));
  const json = subscription.toJSON();
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;
  if (!json.endpoint || !p256dh || !auth) {
    showToast("The browser gave an incomplete subscription. Please try again.", "error");
    return null;
  }
  const { device } = await api.registerPushDevice({ endpoint: json.endpoint, keys: { p256dh, auth } });
  storeDeviceId(device.id);
  return device;
}
