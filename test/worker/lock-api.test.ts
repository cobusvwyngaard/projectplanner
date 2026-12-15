// /api/lock: the app lock. The worker test config sets a made-up APP_LOCK_CODE
// (vitest.config.ts). Time is controlled by moving locked_until in the table
// or by passing `now` to the throttle, as the login tests do.

import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { Hono } from "hono";
import { beforeEach, describe, expect, it } from "vitest";
import type { LockStatusResponse, UnlockResponse } from "../../src/shared/api";
import { apiRouter } from "../../src/worker/api/index";
import type { AppBindings } from "../../src/worker/env";
import { jsonError } from "../../src/worker/lib/http";
import { MINUTE_MS, addMs } from "../../src/worker/lib/time";
import { MAX_FAILURES, beginAttempt, waitSeconds } from "../../src/worker/lock/attempts";
import { asUser, fails, ok } from "../helpers/api";
import { USER_1, USER_2, freshDb } from "../helpers/db";

const CODE = "1234";
const WRONG = "9999";
const off = { APP_LOCK_CODE: undefined };

beforeEach(async () => {
  await freshDb();
});

async function wrong(userId: string, times: number): Promise<void> {
  for (let i = 0; i < times; i++) await fails(asUser(userId).post("/api/lock/unlock", { code: WRONG }), 400);
}

async function row(userId: string) {
  return env.DB.prepare(`SELECT failures, locked_until FROM lock_attempts WHERE user_id = ?`)
    .bind(userId)
    .first<{ failures: number; locked_until: string | null }>();
}

async function endLockout(userId: string): Promise<void> {
  await env.DB.prepare(`UPDATE lock_attempts SET locked_until = ? WHERE user_id = ?`)
    .bind(addMs(new Date(), -1000).toISOString(), userId)
    .run();
}

describe("GET /api/lock", () => {
  it("says the lock is off when there is no valid secret", async () => {
    expect(await ok(asUser(USER_1, off).get<LockStatusResponse>("/api/lock"))).toEqual({ enabled: false });
    expect(await ok(asUser(USER_1, { APP_LOCK_CODE: "12" }).get<LockStatusResponse>("/api/lock"))).toEqual({ enabled: false });
    expect(await ok(asUser(USER_1, { APP_LOCK_CODE: "12ab" }).get<LockStatusResponse>("/api/lock"))).toEqual({ enabled: false });
  });

  it("says the lock is on, and never reveals the code or its length", async () => {
    const result = await asUser(USER_1).get<LockStatusResponse>("/api/lock");
    expect(result).toEqual({ status: 200, body: { enabled: true } });
    expect(JSON.stringify(result.body)).not.toContain(CODE);
  });
});

describe("POST /api/lock/unlock", () => {
  it("is ok for anything when the lock is off", async () => {
    expect(await ok(asUser(USER_1, off).post<UnlockResponse>("/api/lock/unlock", { code: WRONG }))).toEqual({ ok: true });
    expect(await row(USER_1)).toBeNull();
  });

  it("accepts the right code", async () => {
    expect(await ok(asUser(USER_1).post<UnlockResponse>("/api/lock/unlock", { code: CODE }))).toEqual({ ok: true });
  });

  it("refuses a wrong code without saying how close it was, and never echoes the code", async () => {
    for (const guess of [WRONG, "123", "12345", "", "1235"]) {
      const result = await asUser(USER_1).post("/api/lock/unlock", { code: guess });
      expect(result.status).toBe(400);
      const text = JSON.stringify(result.body);
      expect(text).toContain("That code is not right.");
      expect(text).not.toContain(CODE);
    }
    await fails(asUser(USER_1).post("/api/lock/unlock", { code: 1234 }), 400);
    await fails(asUser(USER_1).post("/api/lock/unlock", {}), 400);
  });

  it("refuses every attempt after 5 wrong codes, even the right one, until the wait is over", async () => {
    for (let i = 0; i < MAX_FAILURES; i++) await fails(asUser(USER_1).post("/api/lock/unlock", { code: WRONG }), 400);
    const throttled = await asUser(USER_1).post("/api/lock/unlock", { code: CODE });
    expect(throttled.status).toBe(429);
    expect(JSON.stringify(throttled.body)).not.toContain(CODE);
    expect(await waitSeconds(env.DB, USER_1)).toBeGreaterThan(0);
    expect(await waitSeconds(env.DB, USER_1)).toBeLessThanOrEqual(60);
    await fails(asUser(USER_1).post("/api/lock/unlock", { code: WRONG }), 429);
    // Refused attempts are not counted.
    expect((await row(USER_1))?.failures).toBe(MAX_FAILURES);

    await endLockout(USER_1);
    expect(await ok(asUser(USER_1).post<UnlockResponse>("/api/lock/unlock", { code: CODE }))).toEqual({ ok: true });
  });

  it("sends Retry-After with the 429", async () => {
    const app = new Hono<AppBindings>();
    app.use(async (c, next) => {
      c.set("user", { id: USER_1, email: "a@example.com", display_name: "A", initials: "A", created_at: "2026-01-01T00:00:00.000Z" });
      c.set("sessionId", "test-session");
      await next();
    });
    app.route("/api", apiRouter);
    app.onError(jsonError);
    const send = () =>
      app.request("/api/lock/unlock", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: WRONG }) }, env);
    for (let i = 0; i < MAX_FAILURES; i++) expect((await send()).status).toBe(400);
    const res = await send();
    expect(res.status).toBe(429);
    const retry = Number(res.headers.get("Retry-After"));
    expect(retry).toBeGreaterThan(0);
    expect(retry).toBeLessThanOrEqual(60);
  });

  it("resets the counter on a right code", async () => {
    await wrong(USER_1, 4);
    expect((await row(USER_1))?.failures).toBe(4);
    await ok(asUser(USER_1).post("/api/lock/unlock", { code: CODE }));
    expect(await row(USER_1)).toBeNull();
    // Four more wrong codes are again not enough to lock out.
    await wrong(USER_1, 4);
    expect(await ok(asUser(USER_1).post<UnlockResponse>("/api/lock/unlock", { code: CODE }))).toEqual({ ok: true });
  });

  it("keeps one person's failures apart from another's, and writes no events", async () => {
    for (let i = 0; i < MAX_FAILURES; i++) await fails(asUser(USER_1).post("/api/lock/unlock", { code: WRONG }), 400);
    await fails(asUser(USER_1).post("/api/lock/unlock", { code: CODE }), 429);
    expect(await ok(asUser(USER_2).post<UnlockResponse>("/api/lock/unlock", { code: CODE }))).toEqual({ ok: true });
    const events = await env.DB.prepare(`SELECT COUNT(*) AS n FROM events WHERE entity_type = 'lock_attempts'`).first<{ n: number }>();
    expect(events?.n).toBe(0);
  });
});

describe("the throttle", () => {
  const T0 = new Date("2026-12-15T08:00:00.000Z");

  async function round(now: Date): Promise<void> {
    for (let i = 0; i < MAX_FAILURES; i++) expect((await beginAttempt(env.DB, USER_1, now)).allowed).toBe(true);
  }

  it("waits 60 seconds, then doubles on each further round, up to 15 minutes", async () => {
    const expected = [60, 120, 240, 480, 900, 900];
    let now = T0;
    for (const seconds of expected) {
      await round(now);
      expect(await waitSeconds(env.DB, USER_1, now)).toBe(seconds);
      expect((await beginAttempt(env.DB, USER_1, now)).allowed).toBe(false);
      now = addMs(now, seconds * 1000 + MINUTE_MS / 60);
    }
  });
});

describe("without a session", () => {
  it("is refused before the lock routes", async () => {
    const get = await SELF.fetch("http://localhost:8788/api/lock");
    expect(get.status).toBe(401);
    const post = await SELF.fetch("http://localhost:8788/api/lock/unlock", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: CODE }),
    });
    expect(post.status).toBe(401);
    expect(await post.text()).not.toContain(CODE);
  });
});