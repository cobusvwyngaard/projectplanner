// The only code that writes the push_devices table. Devices are not board
// data, so they do not go through mutate(); like sessions they are written
// here, directly. The endpoint, p256dh and auth values are read only to send a
// message and are never returned by an API or logged.

import type { PushDeviceClass, PushDeviceInfo } from "../../shared/api";
import type { Id } from "../../shared/types";
import { iso } from "../lib/time";
import { ulid } from "../lib/ulid";

/** At most this many devices per person; registering another replaces the oldest. */
export const MAX_DEVICES_PER_USER = 5;

/** What is needed to send to one device. */
export interface PushTarget {
  id: Id;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface PushSubscriptionInput {
  endpoint: string;
  p256dh: string;
  auth: string;
}

const INFO_COLUMNS = "id, user_agent_class, created_at, last_ok_at";

/**
 * True for an address on the push services of the browser makers (Google,
 * Mozilla, Apple, Microsoft), over https. Nothing else is ever contacted, so a
 * registration cannot point the Worker at another server.
 */
export function isPushServiceUrl(endpoint: string): boolean {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.port !== "" || url.username !== "" || url.password !== "") return false;
  const host = url.hostname;
  return (
    host === "fcm.googleapis.com" ||
    host.endsWith(".push.services.mozilla.com") ||
    host.endsWith(".push.apple.com") ||
    host.endsWith(".notify.windows.com")
  );
}

/** A coarse class from the user agent; the user agent itself is never stored. */
export function deviceClassOf(userAgent: string | undefined): PushDeviceClass {
  const ua = userAgent ?? "";
  if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
  if (/Android/i.test(ua)) return "android";
  if (/Windows|Macintosh|X11|Linux|CrOS/i.test(ua)) return "desktop";
  return "other";
}

/**
 * Register a browser for a person. An endpoint that is already known is
 * re-assigned to this person with the new keys (it is the same browser), and
 * the person's oldest devices beyond the cap are removed in the same batch.
 */
export async function registerDevice(
  db: D1Database,
  userId: Id,
  subscription: PushSubscriptionInput,
  deviceClass: PushDeviceClass,
  now: Date = new Date(),
): Promise<PushDeviceInfo> {
  await db.batch([
    db
      .prepare(
        `INSERT INTO push_devices (id, user_id, endpoint, p256dh, auth, user_agent_class, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id, p256dh = excluded.p256dh,
           auth = excluded.auth, user_agent_class = excluded.user_agent_class, created_at = excluded.created_at`,
      )
      .bind(ulid(now.getTime()), userId, subscription.endpoint, subscription.p256dh, subscription.auth, deviceClass, iso(now)),
    db
      .prepare(
        `DELETE FROM push_devices WHERE user_id = ?
           AND id NOT IN (SELECT id FROM push_devices WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT ?)`,
      )
      .bind(userId, userId, MAX_DEVICES_PER_USER),
  ]);
  const row = await db
    .prepare(`SELECT ${INFO_COLUMNS} FROM push_devices WHERE endpoint = ?`)
    .bind(subscription.endpoint)
    .first<PushDeviceInfo>();
  if (!row) throw new Error("The device was not saved.");
  return row;
}

/** This person's devices, oldest first. */
export async function listDevices(db: D1Database, userId: Id): Promise<PushDeviceInfo[]> {
  const { results } = await db
    .prepare(`SELECT ${INFO_COLUMNS} FROM push_devices WHERE user_id = ? ORDER BY created_at, id`)
    .bind(userId)
    .all<PushDeviceInfo>();
  return results;
}

/** Remove one of this person's devices; false when there is no such device of theirs. */
export async function deleteDevice(db: D1Database, userId: Id, id: Id): Promise<boolean> {
  const result = await db.prepare(`DELETE FROM push_devices WHERE id = ? AND user_id = ?`).bind(id, userId).run();
  return result.meta.changes > 0;
}

/** One of this person's devices, for a test notification. */
export async function ownDevice(db: D1Database, userId: Id, id: Id): Promise<PushTarget | null> {
  return db
    .prepare(`SELECT id, endpoint, p256dh, auth FROM push_devices WHERE id = ? AND user_id = ?`)
    .bind(id, userId)
    .first<PushTarget>();
}

/**
 * The devices to notify: everyone's except `exceptUserId`'s (null for nobody
 * excluded), oldest first, at most `limit`.
 */
export async function recipientDevices(db: D1Database, exceptUserId: Id | null, limit: number): Promise<PushTarget[]> {
  const { results } = await db
    .prepare(
      `SELECT id, endpoint, p256dh, auth FROM push_devices
       WHERE (?1 IS NULL OR user_id <> ?1) ORDER BY created_at, id LIMIT ?2`,
    )
    .bind(exceptUserId, limit)
    .all<PushTarget>();
  return results;
}

/** Forget devices the push service says are gone, and stamp the ones it accepted. */
export async function recordDelivery(
  db: D1Database,
  gone: readonly Id[],
  delivered: readonly Id[],
  now: Date = new Date(),
): Promise<void> {
  const statements = [
    ...gone.map((id) => db.prepare(`DELETE FROM push_devices WHERE id = ?`).bind(id)),
    ...delivered.map((id) => db.prepare(`UPDATE push_devices SET last_ok_at = ? WHERE id = ?`).bind(iso(now), id)),
  ];
  if (statements.length > 0) await db.batch(statements);
}
