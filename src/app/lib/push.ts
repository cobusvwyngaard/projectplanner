// Pure helpers for Settings › Notifications: what a device is called, the key
// the browser subscribes with, and whether the browser can do push at all.

import type { PushDeviceClass } from "../../shared/api";

/** Where this browser remembers which of the person's devices it is. */
export const PUSH_DEVICE_KEY = "planner.push.device";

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
