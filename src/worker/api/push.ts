// /api/push: whether push notifications work on this server, and this person's
// devices. A device is registered when someone switches notifications on in
// Settings, and removed when they switch them off. The endpoint and keys are
// accepted here and never sent back or logged (src/worker/push/devices.ts).

import { Hono } from "hono";
import { z } from "zod";
import type { PushDeviceResponse, PushStateResponse, PushTestResponse } from "../../shared/api";
import type { AppBindings } from "../env";
import { ConflictError, NotFoundError } from "../lib/errors";
import { jsonBody } from "../lib/http";
import { fromBase64Url } from "../push/base64url";
import { deleteDevice, deviceClassOf, isPushServiceUrl, listDevices, ownDevice, registerDevice } from "../push/devices";
import { sendToDevices, vapidKeys } from "../push/send";

const NOT_SET_UP = "Notifications are not set up on this planner yet.";

/** Base64url that decodes to exactly `bytes` bytes (and, for a key, starts with the 0x04 point marker). */
function base64Bytes(bytes: number, point: boolean) {
  return (value: string): boolean => {
    try {
      const decoded = fromBase64Url(value);
      return decoded.length === bytes && (!point || decoded[0] === 4);
    } catch {
      return false;
    }
  };
}

const registerBody = z.strictObject({
  endpoint: z
    .string()
    .max(2048)
    .refine(isPushServiceUrl, "endpoint must be an address on a browser maker's push service."),
  keys: z.strictObject({
    p256dh: z.string().refine(base64Bytes(65, true), "p256dh must be a P-256 public key."),
    auth: z.string().refine(base64Bytes(16, false), "auth must be 16 bytes."),
  }),
});

const testBody = z.strictObject({ device_id: z.string().min(1).max(64) });

export const pushRouter = new Hono<AppBindings>()
  .get("/", async (c) => {
    const keys = vapidKeys(c.env);
    const body: PushStateResponse = {
      enabled: keys !== null,
      public_key: keys?.publicKey ?? null,
      devices: await listDevices(c.env.DB, c.get("user").id),
    };
    return c.json(body);
  })
  .post("/devices", async (c) => {
    if (!vapidKeys(c.env)) throw new ConflictError(NOT_SET_UP);
    const body = await jsonBody(c, registerBody);
    const device = await registerDevice(
      c.env.DB,
      c.get("user").id,
      { endpoint: body.endpoint, p256dh: body.keys.p256dh, auth: body.keys.auth },
      deviceClassOf(c.req.header("user-agent")),
    );
    const response: PushDeviceResponse = { device };
    return c.json(response, 201);
  })
  .delete("/devices/:id", async (c) => {
    if (!(await deleteDevice(c.env.DB, c.get("user").id, c.req.param("id")))) {
      throw new NotFoundError("No such device.");
    }
    return c.json({ ok: true });
  })
  .post("/test", async (c) => {
    if (!vapidKeys(c.env)) throw new ConflictError(NOT_SET_UP);
    const body = await jsonBody(c, testBody);
    const device = await ownDevice(c.env.DB, c.get("user").id, body.device_id);
    if (!device) throw new NotFoundError("No such device.");
    const summary = await sendToDevices(c.env, [device], {
      title: "Shared Planner",
      body: "This is a test notification.",
      tag: "test",
      url: "/settings",
    });
    const response: PushTestResponse = { delivered: summary.sent === 1, removed: summary.gone === 1 };
    return c.json(response);
  });
