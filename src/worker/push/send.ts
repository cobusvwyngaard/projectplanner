// Sending Web Push messages (RFC 8030) to the push services of the browser
// makers. Each message is encrypted for its device (./encrypt.ts) and signed
// with the VAPID key (./vapid.ts). Logs hold counts only: never an endpoint, a
// key or any message text.

import type { AppEnv } from "../env";
import { recordDelivery, type PushTarget } from "./devices";
import { fromBase64Url } from "./base64url";
import { encryptPayload } from "./encrypt";
import { vapidAuthorization } from "./vapid";

/** The bindings pushing needs. */
export type PushEnv = Pick<AppEnv, "DB" | "VAPID_PRIVATE_KEY" | "VAPID_PUBLIC_KEY">;

/** Everything a notification carries, and nothing else. */
export interface PushMessage {
  title: string;
  body: string;
  /** A notification with the same tag replaces an unread one */
  tag: string;
  /** Same-origin path (and query) to open */
  url: string;
}

export interface VapidKeys {
  privateKey: string;
  publicKey: string;
}

export type DeliveryOutcome = "ok" | "gone" | "failed";

/** How long a push service keeps a message for a device that is offline. */
const TTL_SECONDS = 24 * 60 * 60;

/** The keys, or null when either is missing: then push is silently off. */
export function vapidKeys(env: Pick<AppEnv, "VAPID_PRIVATE_KEY" | "VAPID_PUBLIC_KEY">): VapidKeys | null {
  const privateKey = env.VAPID_PRIVATE_KEY?.trim();
  const publicKey = env.VAPID_PUBLIC_KEY?.trim();
  return privateKey && publicKey ? { privateKey, publicKey } : null;
}

/** Send one encrypted message. A 404 or 410 means the browser has dropped the subscription. */
async function deliver(keys: VapidKeys, device: PushTarget, payload: Uint8Array, now: Date): Promise<DeliveryOutcome> {
  try {
    const body = await encryptPayload(payload, fromBase64Url(device.p256dh), fromBase64Url(device.auth));
    const response = await fetch(device.endpoint, {
      method: "POST",
      headers: {
        Authorization: await vapidAuthorization(device.endpoint, keys.privateKey, keys.publicKey, now),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: String(TTL_SECONDS),
        Urgency: "normal",
      },
      body,
    });
    if (response.status === 404 || response.status === 410) return "gone";
    return response.ok ? "ok" : "failed";
  } catch {
    return "failed";
  }
}

/** How many devices a send reached, found gone (and deleted) or could not reach. */
export interface DeliverySummary {
  sent: number;
  gone: number;
  failed: number;
}

/**
 * Send `message` to every device. A device the push service reports gone is
 * deleted; any other failure is tried once more and, if it fails again, only
 * counted. Never throws: a failed push must not touch the write that caused it.
 */
export async function sendToDevices(
  env: PushEnv,
  devices: readonly PushTarget[],
  message: PushMessage,
  now: Date = new Date(),
): Promise<DeliverySummary> {
  const none: DeliverySummary = { sent: 0, gone: 0, failed: 0 };
  const keys = vapidKeys(env);
  if (!keys || devices.length === 0) return none;
  try {
    const payload = new TextEncoder().encode(JSON.stringify(message));
    const attempt = async (list: readonly PushTarget[]) =>
      Promise.all(list.map(async (device) => ({ device, outcome: await deliver(keys, device, payload, now) })));

    const first = await attempt(devices);
    const retried = await attempt(first.filter((r) => r.outcome === "failed").map((r) => r.device));
    const settled = [...first.filter((r) => r.outcome !== "failed"), ...retried];

    const gone = settled.filter((r) => r.outcome === "gone").map((r) => r.device.id);
    const delivered = settled.filter((r) => r.outcome === "ok").map((r) => r.device.id);
    const failed = settled.filter((r) => r.outcome === "failed").length;
    await recordDelivery(env.DB, gone, delivered, now);
    if (gone.length > 0 || failed > 0) console.log(`push: ${delivered.length} sent, ${gone.length} gone, ${failed} failed`);
    return { sent: delivered.length, gone: gone.length, failed };
  } catch (err) {
    console.error(`push: sending stopped with ${err instanceof Error ? err.name : "an error"}`);
    return { ...none, failed: devices.length };
  }
}
