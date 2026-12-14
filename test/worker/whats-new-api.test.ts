// /api/whats-new: the per-person "seen" marker. It never moves backwards and
// only accepts ids from the release notes.

import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import type { WhatsNewSeenResponse } from "../../src/shared/api";
import { WHATS_NEW } from "../../src/shared/whats-new";
import { asUser, fails, ok } from "../helpers/api";
import { USER_1, USER_2, freshDb } from "../helpers/db";

const newest = WHATS_NEW[0]?.id ?? "";
const older = WHATS_NEW[1]?.id ?? "";

beforeEach(async () => {
  await freshDb();
});

describe("/api/whats-new", () => {
  it("starts with nothing seen", async () => {
    expect(await ok(asUser(USER_1).get<WhatsNewSeenResponse>("/api/whats-new"))).toEqual({ seen_id: null });
  });

  it("stores the id it is given", async () => {
    expect(await ok(asUser(USER_1).put<WhatsNewSeenResponse>("/api/whats-new", { seen_id: newest }))).toEqual({
      seen_id: newest,
    });
    expect(await ok(asUser(USER_1).get<WhatsNewSeenResponse>("/api/whats-new"))).toEqual({ seen_id: newest });
  });

  it("moves forwards but never backwards", async () => {
    await ok(asUser(USER_1).put("/api/whats-new", { seen_id: older }));
    expect((await ok(asUser(USER_1).put<WhatsNewSeenResponse>("/api/whats-new", { seen_id: newest }))).seen_id).toBe(newest);
    expect((await ok(asUser(USER_1).put<WhatsNewSeenResponse>("/api/whats-new", { seen_id: older }))).seen_id).toBe(newest);
    expect((await ok(asUser(USER_1).get<WhatsNewSeenResponse>("/api/whats-new"))).seen_id).toBe(newest);
  });

  it("refuses an id that is not an entry, and an unusable body", async () => {
    await fails(asUser(USER_1).put("/api/whats-new", { seen_id: "no-such-entry" }), 400);
    await fails(asUser(USER_1).put("/api/whats-new", {}), 400);
    await fails(asUser(USER_1).put("/api/whats-new", { seen_id: newest, extra: 1 }), 400);
    expect((await ok(asUser(USER_1).get<WhatsNewSeenResponse>("/api/whats-new"))).seen_id).toBeNull();
  });

  it("keeps one person's marker apart from another's, and writes no events", async () => {
    await ok(asUser(USER_1).put("/api/whats-new", { seen_id: newest }));
    expect(await ok(asUser(USER_2).get<WhatsNewSeenResponse>("/api/whats-new"))).toEqual({ seen_id: null });
    await ok(asUser(USER_2).put("/api/whats-new", { seen_id: older }));
    expect((await ok(asUser(USER_1).get<WhatsNewSeenResponse>("/api/whats-new"))).seen_id).toBe(newest);
    const events = await env.DB.prepare(`SELECT COUNT(*) AS n FROM events WHERE entity_type = 'whats_new_seen'`).first<{ n: number }>();
    expect(events?.n).toBe(0);
  });
});
