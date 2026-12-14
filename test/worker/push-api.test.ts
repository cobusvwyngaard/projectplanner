// /api/push: the state, registering a device, removing it and the test
// notification. Nothing returned by it ever holds an endpoint or a key.

import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PushDeviceResponse, PushStateResponse, PushTestResponse } from "../../src/shared/api";
import { isPushServiceUrl } from "../../src/worker/push/devices";
import { asUser, fails, ok } from "../helpers/api";
import { USER_1, USER_2, freshDb } from "../helpers/db";
import { decryptPush, makeSubscription, makeVapidKeys } from "../helpers/push";

const ENDPOINT = "https://fcm.googleapis.com/fcm/send/example-registered-device";

async function registration(endpoint = ENDPOINT) {
  const subscription = await makeSubscription(endpoint);
  return { subscription, body: { endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } } };
}

beforeEach(async () => {
  await freshDb();
  const keys = await makeVapidKeys();
  env.VAPID_PRIVATE_KEY = keys.privateKey;
  env.VAPID_PUBLIC_KEY = keys.publicKey;
});

afterEach(() => {
  vi.restoreAllMocks();
  env.VAPID_PRIVATE_KEY = "";
  env.VAPID_PUBLIC_KEY = "";
});

describe("GET /api/push", () => {
  it("says it is on, with the public key, and lists only this person's devices", async () => {
    const mine = await ok(asUser(USER_1).post<PushDeviceResponse>("/api/push/devices", (await registration()).body));
    await ok(asUser(USER_2).post("/api/push/devices", (await registration("https://fcm.googleapis.com/fcm/send/other")).body));
    const state = await ok(asUser(USER_1).get<PushStateResponse>("/api/push"));
    expect(state.enabled).toBe(true);
    expect(state.public_key).toBe(env.VAPID_PUBLIC_KEY);
    expect(state.devices).toEqual([mine.device]);
  });

  it("says it is off, and gives no key, when the server has none", async () => {
    env.VAPID_PRIVATE_KEY = "";
    const state = await ok(asUser(USER_1).get<PushStateResponse>("/api/push"));
    expect(state).toEqual({ enabled: false, public_key: null, devices: [] });
  });

  it("does not leak the private key", async () => {
    const text = JSON.stringify(await ok(asUser(USER_1).get("/api/push")));
    expect(text).not.toContain(env.VAPID_PRIVATE_KEY);
  });
});

describe("POST /api/push/devices", () => {
  it("registers a device with a coarse class and returns neither endpoint nor keys", async () => {
    const { body } = await registration();
    const { device } = await ok(asUser(USER_1).post<PushDeviceResponse>("/api/push/devices", body));
    expect(Object.keys(device).sort()).toEqual(["created_at", "id", "last_ok_at", "user_agent_class"]);
    expect(device.user_agent_class).toBe("other");
    const text = JSON.stringify(await ok(asUser(USER_1).get("/api/push")));
    expect(text).not.toContain(ENDPOINT);
    expect(text).not.toContain(body.keys.p256dh);
    expect(text).not.toContain(body.keys.auth);
  });

  it("refuses an address that is not a browser maker's push service", async () => {
    const { subscription } = await registration();
    for (const endpoint of [
      "http://fcm.googleapis.com/fcm/send/x",
      "https://internal.example.com/hook",
      "https://fcm.googleapis.com.example.org/x",
      "https://user:pass@fcm.googleapis.com/x",
      "https://fcm.googleapis.com:8443/x",
      "not a url",
    ]) {
      const error = await fails(
        asUser(USER_1).post("/api/push/devices", { endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } }),
        400,
      );
      expect(error.code, endpoint).toBe("invalid_request");
    }
    expect((await ok(asUser(USER_1).get<PushStateResponse>("/api/push"))).devices).toEqual([]);
  });

  it("refuses keys of the wrong size and unknown fields", async () => {
    const { body } = await registration();
    await fails(asUser(USER_1).post("/api/push/devices", { ...body, keys: { ...body.keys, auth: "AAAA" } }), 400);
    await fails(asUser(USER_1).post("/api/push/devices", { ...body, keys: { ...body.keys, p256dh: "AAAA" } }), 400);
    await fails(asUser(USER_1).post("/api/push/devices", { ...body, extra: true }), 400);
  });

  it("is refused while the server has no keys", async () => {
    env.VAPID_PUBLIC_KEY = "";
    const { body } = await registration();
    const error = await fails(asUser(USER_1).post("/api/push/devices", body), 409);
    expect(error.message).toContain("not set up");
  });
});

describe("DELETE /api/push/devices/:id", () => {
  it("removes the person's own device", async () => {
    const { device } = await ok(asUser(USER_1).post<PushDeviceResponse>("/api/push/devices", (await registration()).body));
    await ok(asUser(USER_1).send("DELETE", `/api/push/devices/${device.id}`));
    expect((await ok(asUser(USER_1).get<PushStateResponse>("/api/push"))).devices).toEqual([]);
  });

  it("cannot remove someone else's device, or one that does not exist", async () => {
    const { device } = await ok(asUser(USER_1).post<PushDeviceResponse>("/api/push/devices", (await registration()).body));
    await fails(asUser(USER_2).send("DELETE", `/api/push/devices/${device.id}`), 404);
    await fails(asUser(USER_1).send("DELETE", "/api/push/devices/does-not-exist"), 404);
    expect((await ok(asUser(USER_1).get<PushStateResponse>("/api/push"))).devices).toHaveLength(1);
  });
});

describe("POST /api/push/test", () => {
  it("sends one test notification to the named device only", async () => {
    const mine = await registration();
    const { device } = await ok(asUser(USER_1).post<PushDeviceResponse>("/api/push/devices", mine.body));
    const other = await registration("https://fcm.googleapis.com/fcm/send/second");
    await ok(asUser(USER_1).post("/api/push/devices", other.body));
    const bodies: Record<string, Uint8Array> = {};
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const endpoint = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      bodies[endpoint] = init?.body instanceof Uint8Array ? init.body : new Uint8Array();
      return new Response(null, { status: 201 });
    });

    const result = await ok(asUser(USER_1).post<PushTestResponse>("/api/push/test", { device_id: device.id }));
    expect(result).toEqual({ delivered: true, removed: false });
    expect(Object.keys(bodies)).toEqual([ENDPOINT]);
    expect(await decryptPush(bodies[ENDPOINT] ?? new Uint8Array(), mine.subscription)).toEqual({
      title: "Shared Planner",
      body: "This is a test notification.",
      tag: "test",
      url: "/settings",
    });
  });

  it("says so, and forgets the device, when the push service reports it gone", async () => {
    const { device } = await ok(asUser(USER_1).post<PushDeviceResponse>("/api/push/devices", (await registration()).body));
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 410 }));
    vi.spyOn(console, "log").mockImplementation(() => undefined);
    const result = await ok(asUser(USER_1).post<PushTestResponse>("/api/push/test", { device_id: device.id }));
    expect(result).toEqual({ delivered: false, removed: true });
    expect((await ok(asUser(USER_1).get<PushStateResponse>("/api/push"))).devices).toEqual([]);
  });

  it("cannot test someone else's device, and is refused without keys", async () => {
    const { device } = await ok(asUser(USER_1).post<PushDeviceResponse>("/api/push/devices", (await registration()).body));
    await fails(asUser(USER_2).post("/api/push/test", { device_id: device.id }), 404);
    env.VAPID_PRIVATE_KEY = "";
    await fails(asUser(USER_1).post("/api/push/test", { device_id: device.id }), 409);
  });
});

describe("isPushServiceUrl", () => {
  it("accepts the push services of Google, Mozilla, Apple and Microsoft", () => {
    for (const endpoint of [
      "https://fcm.googleapis.com/fcm/send/abc",
      "https://updates.push.services.mozilla.com/wpush/v2/abc",
      "https://web.push.apple.com/abc",
      "https://wns2-par02p.notify.windows.com/w/?token=abc",
    ]) {
      expect(isPushServiceUrl(endpoint), endpoint).toBe(true);
    }
  });
});
