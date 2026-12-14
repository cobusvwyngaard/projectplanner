import { beforeEach, describe, expect, it } from "vitest";
import { SELF } from "cloudflare:test";
import { env } from "cloudflare:workers";
import type { FeedbackListResponse, FeedbackResponse } from "../../src/shared/api";
import { createFeedback } from "../../src/worker/feedback/store";
import { asUser, fails, ok } from "../helpers/api";
import { ORIGIN, call, signIn } from "../helpers/auth";
import { USER_1, USER_2, eventsFor, freshDb } from "../helpers/db";

let db: D1Database;
let api: ReturnType<typeof asUser>;

beforeEach(async () => {
  db = await freshDb();
  api = asUser(USER_1);
  env.TRANSCRIBER = "mock";
  env.ELEVENLABS_API_KEY = "placeholder-not-a-real-key";
});

function textForm(text: string, page = "/board"): FormData {
  const fd = new FormData();
  fd.append("kind", "text");
  fd.append("text", text);
  fd.append("page", page);
  return fd;
}

function voiceForm(bytes: Uint8Array, type = "audio/webm", page = "/list"): FormData {
  const fd = new FormData();
  fd.append("kind", "voice");
  fd.append("file", new File([bytes], "note.webm", { type }));
  fd.append("page", page);
  return fd;
}

async function seed(id: string, text: string, createdAt: string, user = USER_1, page = "/list"): Promise<void> {
  await createFeedback(db, { id, authorUserId: user, kind: "text", text, audio: null, page }, new Date(createdAt));
}

describe("POST /api/feedback", () => {
  it("stores text feedback, trimmed, with the page and a create event without the text", async () => {
    const res = await ok(api.post<FeedbackResponse>("/api/feedback", textForm("  Make it pink  ", "/settings")));
    expect(res.feedback).toMatchObject({
      kind: "text",
      text: "Make it pink",
      page: "/settings",
      status: "new",
      transcript_status: "none",
      author_user_id: USER_1,
      author_initials: "P1",
      audio_key: null,
    });
    const events = await eventsFor("feedback", res.feedback.id);
    expect(events).toHaveLength(1);
    expect(JSON.stringify(events)).not.toContain("Make it pink");
  });

  it("stores voice feedback under feedback/ and transcribes it", async () => {
    const res = await api.post<FeedbackResponse>("/api/feedback", voiceForm(new Uint8Array([1, 2, 3])));
    expect(res.status).toBe(201);
    expect(res.body.feedback.audio_key).toMatch(/^feedback\/\d{4}\/\d{2}\/.+\.webm$/);
    expect(res.body.feedback.audio_bytes).toBe(3);
    expect(res.body.feedback.transcript_status).toBe("pending");
    const list = await ok(api.get<FeedbackListResponse>("/api/feedback"));
    expect(list.feedback[0]?.transcript_status).toBe("done");
    expect(list.feedback[0]?.text).toMatch(/^Mock transcript/);
  });

  it("is never a capture", async () => {
    await ok(api.post("/api/feedback", textForm("Hello")));
    await ok(api.post("/api/feedback", voiceForm(new Uint8Array([1]))));
    const captures = await db.prepare(`SELECT COUNT(*) AS n FROM captures`).first<{ n: number }>();
    expect(captures?.n).toBe(0);
    const inbox = await ok(api.get<{ captures: unknown[] }>("/api/captures"));
    expect(inbox.captures).toEqual([]);
  });

  it("refuses bad input", async () => {
    await fails(api.post("/api/feedback", textForm("   ")), 400);
    await fails(api.post("/api/feedback", textForm("x".repeat(20001))), 400);
    await fails(api.post("/api/feedback", textForm("Hi", "board")), 400);
    await fails(api.post("/api/feedback", textForm("Hi", "/board?item=task:1")), 400);
    await fails(api.post("/api/feedback", voiceForm(new Uint8Array([1]), "text/plain")), 400);
    await fails(api.post("/api/feedback", voiceForm(new Uint8Array())), 400);
    const fd = new FormData();
    fd.append("kind", "file");
    fd.append("page", "/board");
    await fails(api.post("/api/feedback", fd), 400);
  });

  it("refuses a file over 50 MB", async () => {
    const session = await signIn();
    const res = await SELF.fetch(`${ORIGIN}/api/feedback`, {
      method: "POST",
      headers: { Cookie: session.cookie, Origin: ORIGIN, "Content-Length": String(51 * 1024 * 1024) },
      body: voiceForm(new Uint8Array([1])),
    });
    expect(res.status).toBe(413);
  });

  it("keeps the session and same-origin rules", async () => {
    expect((await call("/api/feedback", { method: "POST", body: textForm("Hi") })).status).toBe(401);
    expect((await call("/api/feedback")).status).toBe(401);
    const session = await signIn();
    const cross = await SELF.fetch(`${ORIGIN}/api/feedback`, {
      method: "POST",
      headers: { Cookie: session.cookie, Origin: "https://example.org" },
      body: textForm("Hi"),
    });
    expect(cross.status).toBe(403);
  });
});

describe("GET /api/feedback", () => {
  it("shows everyone's feedback, newest first, with the author's initials", async () => {
    await seed("FB1", "First", "2026-10-14T08:00:00.000Z", USER_1);
    await seed("FB2", "Second", "2026-10-15T08:00:00.000Z", USER_2);
    const mine = await ok(api.get<FeedbackListResponse>("/api/feedback"));
    expect(mine.feedback.map((f) => [f.id, f.author_initials])).toEqual([["FB2", "P2"], ["FB1", "P1"]]);
    const theirs = await ok(asUser(USER_2).get<FeedbackListResponse>("/api/feedback"));
    expect(theirs.feedback).toHaveLength(2);
  });
});

describe("GET /api/feedback/:id/audio", () => {
  async function voiceId(): Promise<string> {
    const res = await ok(api.post<FeedbackResponse>("/api/feedback", voiceForm(new Uint8Array([10, 11, 12, 13, 14]))));
    return res.feedback.id;
  }

  it("streams the whole file, HEAD and Ranges", async () => {
    const id = await voiceId();
    const whole = await api.app.request(`/api/feedback/${id}/audio`, {}, env);
    expect(whole.status).toBe(200);
    expect(whole.headers.get("Content-Type")).toBe("audio/webm");
    expect(whole.headers.get("Accept-Ranges")).toBe("bytes");
    expect([...new Uint8Array(await whole.arrayBuffer())]).toEqual([10, 11, 12, 13, 14]);
    const part = await api.app.request(`/api/feedback/${id}/audio`, { headers: { Range: "bytes=1-3" } }, env);
    expect(part.status).toBe(206);
    expect(part.headers.get("Content-Range")).toBe("bytes 1-3/5");
    expect([...new Uint8Array(await part.arrayBuffer())]).toEqual([11, 12, 13]);
    const tail = await api.app.request(`/api/feedback/${id}/audio`, { headers: { Range: "bytes=-2" } }, env);
    expect(tail.headers.get("Content-Range")).toBe("bytes 3-4/5");
    const beyond = await api.app.request(`/api/feedback/${id}/audio`, { headers: { Range: "bytes=10-20" } }, env);
    expect(beyond.status).toBe(416);
    const head = await api.app.request(`/api/feedback/${id}/audio`, { method: "HEAD" }, env);
    expect(head.status).toBe(200);
    expect(head.headers.get("Content-Length")).toBe("5");
  });

  it("is 404 for text feedback and unknown ids", async () => {
    await seed("FB1", "Hello", "2026-10-14T08:00:00.000Z");
    await fails(api.get("/api/feedback/FB1/audio"), 404);
    await fails(api.get("/api/feedback/NOPE/audio"), 404);
  });
});

describe("PATCH /api/feedback/:id", () => {
  it("marks done with a note, reopens, and writes one event per status change", async () => {
    await seed("FB1", "Hello", "2026-10-14T08:00:00.000Z");
    const done = await ok(asUser(USER_2).patch<FeedbackResponse>("/api/feedback/FB1", { status: "done", handled_note: "Fixed" }));
    expect(done.feedback).toMatchObject({ status: "done", handled_note: "Fixed" });
    expect(done.feedback.handled_at).not.toBeNull();
    const reopened = await ok(api.patch<FeedbackResponse>("/api/feedback/FB1", { status: "new" }));
    expect(reopened.feedback).toMatchObject({ status: "new", handled_note: null, handled_at: null });
    const events = await eventsFor("feedback", "FB1");
    expect(events.map((e) => [e.action, e.actor_user_id, e.after?.status])).toEqual([
      ["create", USER_1, "new"],
      ["update", USER_2, "done"],
      ["update", USER_1, "new"],
    ]);
    expect(JSON.stringify(events)).not.toMatch(/Fixed|Hello/);
  });

  it("validates and reports unknown ids", async () => {
    await seed("FB1", "Hello", "2026-10-14T08:00:00.000Z");
    await fails(api.patch("/api/feedback/FB1", { status: "bogus" }), 400);
    await fails(api.patch("/api/feedback/FB1", {}), 400);
    await fails(api.patch("/api/feedback/FB1", { status: "done", text: "edited" }), 400);
    await fails(api.patch("/api/feedback/NOPE", { status: "done" }), 404);
  });
});

describe("POST /api/feedback/export", () => {
  async function exportText(body?: unknown): Promise<{ status: number; type: string | null; disposition: string | null; text: string }> {
    const res = await api.app.request(
      "/api/feedback/export",
      body === undefined ? { method: "POST" } : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) },
      env,
    );
    return { status: res.status, type: res.headers.get("Content-Type"), disposition: res.headers.get("Content-Disposition"), text: await res.text() };
  }

  it("is empty when nothing is new", async () => {
    const res = await exportText();
    expect(res.status).toBe(200);
    expect(res.text).toBe("");
  });

  it("writes the exact format, oldest first, only for new items", async () => {
    await seed("FB2", "Second thing\nover two lines", "2026-10-15T08:00:00.000Z", USER_2, "/board");
    await seed("FB1", "  First thing  ", "2026-10-14T08:00:00.000Z", USER_1, "/list");
    await seed("FB3", "Already handled", "2026-10-16T08:00:00.000Z");
    await ok(api.patch("/api/feedback/FB3", { status: "done" }));
    // 23:30 UTC on the 14th is 01:30 on the 15th in South Africa.
    await seed("FB4", "Late night", "2026-10-14T23:30:00.000Z", USER_1, "/settings");
    // A voice note still waiting for its transcript, and one whose transcription failed.
    await db.batch([
      db.prepare(
        `INSERT INTO feedback (id, author_user_id, kind, audio_key, audio_mime, audio_bytes, transcript_status, page, status, created_at)
         VALUES ('FB5', ?, 'voice', 'feedback/2026/10/FB5.webm', 'audio/webm', 3, 'pending', '/inbox', 'new', '2026-10-17T08:00:00.000Z')`,
      ).bind(USER_1),
      db.prepare(
        `INSERT INTO feedback (id, author_user_id, kind, audio_key, audio_mime, audio_bytes, transcript_status, page, status, created_at)
         VALUES ('FB6', ?, 'voice', 'feedback/2026/10/FB6.webm', 'audio/webm', 3, 'failed', '/activity', 'new', '2026-10-18T08:00:00.000Z')`,
      ).bind(USER_2),
      db.prepare(
        `INSERT INTO feedback (id, author_user_id, kind, text, audio_key, audio_mime, audio_bytes, transcript_status, page, status, created_at)
         VALUES ('FB7', ?, 'voice', 'Heard this', 'feedback/2026/10/FB7.webm', 'audio/webm', 3, 'done', '/projects', 'new', '2026-10-19T08:00:00.000Z')`,
      ).bind(USER_1),
    ]);
    const res = await exportText();
    expect(res.status).toBe(200);
    expect(res.type).toBe("text/markdown; charset=utf-8");
    expect(res.disposition).toBe('attachment; filename="feedback.md"');
    expect(res.text).toBe(
      [
        "## FB-FB1 · 14 Oct 2026 · P1 · /list",
        "Status: new",
        "First thing",
        "Audio: no",
        "",
        "## FB-FB4 · 15 Oct 2026 · P1 · /settings",
        "Status: new",
        "Late night",
        "Audio: no",
        "",
        "## FB-FB2 · 15 Oct 2026 · P2 · /board",
        "Status: new",
        "Second thing",
        "over two lines",
        "Audio: no",
        "",
        "## FB-FB5 · 17 Oct 2026 · P1 · /inbox",
        "Status: new",
        "(voice note, transcription pending)",
        "Audio: yes",
        "",
        "## FB-FB6 · 18 Oct 2026 · P2 · /activity",
        "Status: new",
        "(voice note, transcription failed)",
        "Audio: yes",
        "",
        "## FB-FB7 · 19 Oct 2026 · P1 · /projects",
        "Status: new",
        "Heard this",
        "Audio: yes",
        "",
      ].join("\n"),
    );
  });

  it("does not change anything without confirm, and marks exactly the exported items with it", async () => {
    await seed("FB1", "One", "2026-10-14T08:00:00.000Z");
    await seed("FB2", "Two", "2026-10-15T08:00:00.000Z");
    await seed("FB3", "Three", "2026-10-16T08:00:00.000Z");
    await ok(api.patch("/api/feedback/FB3", { status: "done", handled_note: "Not needed" }));

    await exportText({});
    await exportText({ confirm: false });
    const unchanged = await ok(api.get<FeedbackListResponse>("/api/feedback"));
    expect(unchanged.feedback.map((f) => f.status).sort()).toEqual(["done", "new", "new"]);

    const confirmed = await exportText({ confirm: true });
    expect(confirmed.text).toContain("FB-FB1");
    expect(confirmed.text).toContain("FB-FB2");
    expect(confirmed.text).not.toContain("FB-FB3");
    const after = await ok(api.get<FeedbackListResponse>("/api/feedback"));
    expect(Object.fromEntries(after.feedback.map((f) => [f.id, f.status]))).toEqual({ FB1: "in_repo", FB2: "in_repo", FB3: "done" });
    expect(after.feedback.find((f) => f.id === "FB3")?.handled_note).toBe("Not needed");
    expect(after.feedback.find((f) => f.id === "FB1")?.handled_at).not.toBeNull();

    // Once saved, nothing is new any more.
    expect((await exportText({ confirm: true })).text).toBe("");
    const events = await eventsFor("feedback", "FB1");
    expect(events.map((e) => e.after?.status)).toEqual(["new", "in_repo"]);
  });

  it("refuses an unknown field", async () => {
    await fails(api.post("/api/feedback/export", { confirm: true, extra: 1 }), 400);
  });
});
