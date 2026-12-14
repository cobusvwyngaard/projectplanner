import { beforeEach, describe, expect, it } from "vitest";
import { env } from "cloudflare:workers";
import { loadChanges } from "../../src/worker/board/feed";
import { runScheduled } from "../../src/worker/cron";
import { createFeedback, loadFeedback, markInRepo, setFeedbackStatus } from "../../src/worker/feedback/store";
import { feedbackKey } from "../../src/worker/feedback/storage";
import { transcribeFeedback } from "../../src/worker/feedback/transcribe";
import { USER_1, allEvents, eventsFor, freshDb } from "../helpers/db";

let db: D1Database;

beforeEach(async () => {
  db = await freshDb();
  env.TRANSCRIBER = "mock";
  env.ELEVENLABS_API_KEY = "placeholder-not-a-real-key";
});

async function voice(id: string, body: string): Promise<void> {
  const key = feedbackKey(id, "audio/webm");
  await env.AUDIO.put(key, new TextEncoder().encode(body), { httpMetadata: { contentType: "audio/webm" } });
  await createFeedback(db, { id, authorUserId: USER_1, kind: "voice", text: null, audio: { key, mime: "audio/webm", bytes: body.length }, page: "/board" });
}

describe("feedback storage", () => {
  it("keeps audio under its own prefix", () => {
    expect(feedbackKey("ABC", "audio/webm;codecs=opus", new Date("2026-10-14T10:00:00Z"))).toBe("feedback/2026/10/ABC.webm");
  });

  it("writes one create event without the text", async () => {
    const row = await createFeedback(db, { id: "FB1", authorUserId: USER_1, kind: "text", text: "Secret wording", audio: null, page: "/list" });
    expect(row.status).toBe("new");
    expect(row.transcript_status).toBe("none");
    const events = await eventsFor("feedback", "FB1");
    expect(events).toHaveLength(1);
    expect(events[0]?.action).toBe("create");
    expect(events[0]?.actor_user_id).toBe(USER_1);
    expect(JSON.stringify(events)).not.toContain("Secret wording");
  });

  it("writes one event per status change and none for a note alone", async () => {
    await createFeedback(db, { id: "FB1", authorUserId: USER_1, kind: "text", text: "Wording", audio: null, page: "/list" });
    const done = await setFeedbackStatus(db, USER_1, "FB1", "done", "Fixed in the next release");
    expect(done.status).toBe("done");
    expect(done.handled_note).toBe("Fixed in the next release");
    expect(done.handled_at).not.toBeNull();
    await setFeedbackStatus(db, USER_1, "FB1", "done", "A better note");
    const reopened = await setFeedbackStatus(db, USER_1, "FB1", "new", undefined);
    expect(reopened.handled_note).toBeNull();
    expect(reopened.handled_at).toBeNull();
    const events = await eventsFor("feedback", "FB1");
    expect(events.map((e) => e.after?.status)).toEqual(["new", "done", "new"]);
    expect(JSON.stringify(events)).not.toContain("Fixed in the next release");
  });

  it("marks several as in_repo, one event each", async () => {
    await createFeedback(db, { id: "FB1", authorUserId: USER_1, kind: "text", text: "One", audio: null, page: "/list" });
    await createFeedback(db, { id: "FB2", authorUserId: USER_1, kind: "text", text: "Two", audio: null, page: "/list" });
    await markInRepo(db, USER_1, ["FB1", "FB2"]);
    expect((await loadFeedback(db, "FB1"))?.status).toBe("in_repo");
    expect((await loadFeedback(db, "FB2"))?.status).toBe("in_repo");
    expect((await allEvents()).filter((e) => e.entity_type === "feedback" && e.action === "update")).toHaveLength(2);
  });

  it("transcribes a voice note and stores the transcript as its text", async () => {
    await voice("FB1", "abc");
    await transcribeFeedback(env, "FB1");
    const row = await loadFeedback(db, "FB1");
    expect(row?.transcript_status).toBe("done");
    expect(row?.text).toMatch(/^Mock transcript/);
    expect(await eventsFor("feedback", "FB1")).toHaveLength(1);
  });

  it("retries a retryable failure from the cron, and gives up after five attempts", async () => {
    await voice("FB1", "MOCK:500 audio");
    const start = new Date("2026-10-14T10:00:00Z");
    await transcribeFeedback(env, "FB1", start);
    expect((await loadFeedback(db, "FB1"))?.transcript_status).toBe("pending");
    // Not due yet.
    await runScheduled(env, new Date(start.getTime() + 60_000));
    const attempts = async () =>
      (await db.prepare(`SELECT transcribe_attempts AS n FROM feedback WHERE id = 'FB1'`).first<{ n: number }>())?.n;
    expect(await attempts()).toBe(1);
    let when = start.getTime();
    for (let i = 0; i < 6; i++) {
      when += 3 * 60 * 60_000;
      await runScheduled(env, new Date(when));
    }
    expect(await attempts()).toBe(5);
    expect((await loadFeedback(db, "FB1"))?.transcript_status).toBe("failed");
  });

  it("a rejected note fails at once and is not retried", async () => {
    await voice("FB1", "MOCK:422 audio");
    await transcribeFeedback(env, "FB1");
    expect((await loadFeedback(db, "FB1"))?.transcript_status).toBe("failed");
  });

  it("never reaches captures or the change feed's capture rows", async () => {
    await createFeedback(db, { id: "FB1", authorUserId: USER_1, kind: "text", text: "Hello", audio: null, page: "/list" });
    const first = (await allEvents())[0];
    expect(first).toBeDefined();
    const changes = await loadChanges(db, undefined);
    expect(changes.reset).toBe(true);
    const since = await db.prepare(`SELECT id FROM events ORDER BY seq LIMIT 1`).first<{ id: string }>();
    const feed = await loadChanges(db, since?.id);
    expect(feed.captures).toEqual([]);
    expect(JSON.stringify(feed)).not.toContain("Hello");
    const captures = await db.prepare(`SELECT COUNT(*) AS n FROM captures`).first<{ n: number }>();
    expect(captures?.n).toBe(0);
  });
});
