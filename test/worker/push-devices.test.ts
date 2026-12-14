// The push_devices store: registering, the cap of five per person, removing,
// and the coarse device class.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import {
  MAX_DEVICES_PER_USER,
  deleteDevice,
  deviceClassOf,
  listDevices,
  recipientDevices,
  registerDevice,
} from "../../src/worker/push/devices";
import { USER_1, USER_2, freshDb } from "../helpers/db";

const subscription = (n: number) => ({
  endpoint: `https://push.example.com/device-${n}`,
  p256dh: `key-${n}`,
  auth: `auth-${n}`,
});

beforeEach(async () => {
  await freshDb();
});

describe("push devices", () => {
  it("registers a device and lists it without the endpoint or keys", async () => {
    const device = await registerDevice(env.DB, USER_1, subscription(1), "android");
    expect(Object.keys(device).sort()).toEqual(["created_at", "id", "last_ok_at", "user_agent_class"]);
    expect(device.user_agent_class).toBe("android");
    expect(device.last_ok_at).toBeNull();
    expect(await listDevices(env.DB, USER_1)).toEqual([device]);
    expect(await listDevices(env.DB, USER_2)).toEqual([]);
  });

  it("keeps at most five devices per person: the oldest is replaced", async () => {
    const first = await registerDevice(env.DB, USER_1, subscription(0), "desktop", new Date("2026-12-14T08:00:00Z"));
    for (let n = 1; n <= MAX_DEVICES_PER_USER; n++) {
      await registerDevice(env.DB, USER_1, subscription(n), "desktop", new Date(`2026-12-14T08:0${n}:00Z`));
    }
    const devices = await listDevices(env.DB, USER_1);
    expect(devices).toHaveLength(MAX_DEVICES_PER_USER);
    expect(devices.map((d) => d.id)).not.toContain(first.id);
  });

  it("another person's devices do not count towards the cap", async () => {
    for (let n = 0; n < MAX_DEVICES_PER_USER; n++) await registerDevice(env.DB, USER_2, subscription(100 + n), "ios");
    await registerDevice(env.DB, USER_1, subscription(1), "ios");
    expect(await listDevices(env.DB, USER_2)).toHaveLength(MAX_DEVICES_PER_USER);
    expect(await listDevices(env.DB, USER_1)).toHaveLength(1);
  });

  it("registering a known endpoint again keeps one row and gives it to the new person", async () => {
    await registerDevice(env.DB, USER_1, subscription(1), "desktop");
    await registerDevice(env.DB, USER_2, { ...subscription(1), p256dh: "new-key" }, "desktop");
    expect(await listDevices(env.DB, USER_1)).toEqual([]);
    expect(await listDevices(env.DB, USER_2)).toHaveLength(1);
    const rows = await env.DB.prepare(`SELECT p256dh FROM push_devices`).all<{ p256dh: string }>();
    expect(rows.results).toEqual([{ p256dh: "new-key" }]);
  });

  it("removes only the person's own device", async () => {
    const mine = await registerDevice(env.DB, USER_1, subscription(1), "desktop");
    expect(await deleteDevice(env.DB, USER_2, mine.id)).toBe(false);
    expect(await listDevices(env.DB, USER_1)).toHaveLength(1);
    expect(await deleteDevice(env.DB, USER_1, mine.id)).toBe(true);
    expect(await listDevices(env.DB, USER_1)).toEqual([]);
  });

  it("recipientDevices leaves out the excluded person and honours the limit", async () => {
    await registerDevice(env.DB, USER_1, subscription(1), "desktop");
    await registerDevice(env.DB, USER_2, subscription(2), "desktop");
    await registerDevice(env.DB, USER_2, subscription(3), "ios");
    expect((await recipientDevices(env.DB, USER_1, 10)).map((d) => d.endpoint).sort()).toEqual([
      "https://push.example.com/device-2",
      "https://push.example.com/device-3",
    ]);
    expect(await recipientDevices(env.DB, null, 10)).toHaveLength(3);
    expect(await recipientDevices(env.DB, null, 2)).toHaveLength(2);
  });

  it("names the device class with one coarse word, never the user agent", () => {
    expect(deviceClassOf("Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15")).toBe("ios");
    expect(deviceClassOf("Mozilla/5.0 (iPad; CPU OS 17_4 like Mac OS X)")).toBe("ios");
    expect(deviceClassOf("Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/126.0 Mobile Safari/537.36")).toBe("android");
    expect(deviceClassOf("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0 Safari/537.36")).toBe("desktop");
    expect(deviceClassOf("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Firefox/127.0")).toBe("desktop");
    expect(deviceClassOf("curl/8.4.0")).toBe("other");
    expect(deviceClassOf(undefined)).toBe("other");
  });
});
