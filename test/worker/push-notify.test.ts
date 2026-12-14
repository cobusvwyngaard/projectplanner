// When push notifications are sent and what they say, against a mock push
// service (fetch is replaced: nothing leaves the test). The bodies are
// decrypted the way a browser would, to check what a device really receives.

import { env } from "cloudflare:workers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Task } from "../../src/shared/types";
import { claudeActor, SYSTEM_ACTOR } from "../../src/worker/mutate/actor";
import { mutate, mutateMany, type Mutation } from "../../src/worker/mutate/index";
import { createTask } from "../../src/worker/mcp/tools/writes";
import { MAX_DEVICES_PER_BATCH, MAX_TITLE_CHARS, announcer } from "../../src/worker/push/notify";
import { registerDevice, listDevices, type PushTarget } from "../../src/worker/push/devices";
import { asUser, ok } from "../helpers/api";
import { USER_1, USER_2, freshDb, openRun } from "../helpers/db";
import { decryptPush, makeSubscription, makeVapidKeys } from "../helpers/push";

interface Sent {
  endpoint: string;
  authorization: string;
  body: Uint8Array;
}

type Device = Awaited<ReturnType<typeof makeSubscription>> & { id: string };

let sent: Sent[];
/** The HTTP status the mock push service answers with, per endpoint (default 201); "down" throws */
let answers: Map<string, number | "down">;

const endpointOf = (n: number) => `https://fcm.googleapis.com/fcm/send/example-device-${n}`;

async function addDevice(userId: string, n: number): Promise<Device> {
  const subscription = await makeSubscription(endpointOf(n));
  const info = await registerDevice(env.DB, userId, subscription, "desktop");
  return { ...subscription, id: info.id };
}

async function messagesTo(device: Device): Promise<unknown[]> {
  const mine = sent.filter((s) => s.endpoint === device.endpoint);
  return Promise.all(mine.map((s) => decryptPush(s.body, device)));
}

function messageBody(message: unknown): string {
  if (typeof message !== "object" || message === null || !("body" in message) || typeof message.body !== "string") {
    throw new Error("The message has no body.");
  }
  return message.body;
}

async function setKeys(): Promise<void> {
  const keys = await makeVapidKeys();
  env.VAPID_PRIVATE_KEY = keys.privateKey;
  env.VAPID_PUBLIC_KEY = keys.publicKey;
}

beforeEach(async () => {
  await freshDb();
  await setKeys();
  sent = [];
  answers = new Map();
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const endpoint = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const headers = new Headers(init?.headers);
    sent.push({ endpoint, authorization: headers.get("Authorization") ?? "", body: init?.body instanceof Uint8Array ? init.body : new Uint8Array() });
    const answer = answers.get(endpoint) ?? 201;
    if (answer === "down") throw new TypeError("network");
    return new Response(null, { status: answer });
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  env.VAPID_PRIVATE_KEY = "";
  env.VAPID_PUBLIC_KEY = "";
});

describe("who is told", () => {
  it("a new task goes to every device except the person who made it", async () => {
    const mine = await addDevice(USER_1, 1);
    const theirs = await addDevice(USER_2, 2);
    const theirs2 = await addDevice(USER_2, 3);
    const created = await ok(asUser(USER_1).post<{ row: Task }>("/api/tasks", { title: "Book plumber" }));

    expect(await messagesTo(mine)).toEqual([]);
    const expected = {
      title: "Shared Planner",
      body: "Person 1 added a task: Book plumber",
      tag: `human-${USER_1}-task`,
      url: `/board?item=task:${created.row.id}`,
    };
    expect(await messagesTo(theirs)).toEqual([expected]);
    expect(await messagesTo(theirs2)).toEqual([expected]);
    expect(sent).toHaveLength(2);
  });

  it("a new note and a new project are announced as well", async () => {
    const theirs = await addDevice(USER_2, 2);
    const note = await ok(asUser(USER_1).post<{ row: { id: string } }>("/api/notes", { title: "Ideas" }));
    await ok(asUser(USER_1).post("/api/projects", { name: "Garden", colour_hex: "#336699" }));
    const messages = await messagesTo(theirs);
    expect(messages.map(messageBody)).toEqual(["Person 1 added a note: Ideas", "Person 1 added a project: Garden"]);
    expect(messages[0]).toMatchObject({ url: `/board?item=note:${note.row.id}` });
    expect(messages[1]).toMatchObject({ url: "/projects" });
  });

  it("Claude's batch gives one notification per device, and tells the person Claude acts for too", async () => {
    const mine = await addDevice(USER_1, 1);
    const theirs = await addDevice(USER_2, 2);
    const run = await openRun(USER_1);
    const pending: Promise<void>[] = [];
    const announce = announcer(env, (work) => pending.push(work));

    const mutations: Mutation[] = Array.from({ length: 12 }, (_, i) => ({
      entity: "task",
      action: "create",
      values: { title: `Task ${i + 1}`, x: null, y: null },
    }));
    const actor = claudeActor(USER_1, run);
    announce(actor, await mutateMany(env.DB, actor, mutations));
    await Promise.all(pending);

    expect(sent).toHaveLength(2);
    for (const device of [mine, theirs]) {
      const messages = await messagesTo(device);
      expect(messages).toHaveLength(1);
      expect(messageBody(messages[0])).toBe("Claude added 12 items");
      expect(messages[0]).toMatchObject({ url: "/board", tag: `claude-${USER_1}-items` });
    }
  });

  it("one task made by Claude says so, and the tool announces after its batch commits", async () => {
    const mine = await addDevice(USER_1, 1);
    const run = await openRun(USER_1);
    const pending: Promise<void>[] = [];
    const announce = announcer(env, (work) => pending.push(work));
    const result = await createTask(
      { db: env.DB, userId: USER_1, now: new Date(), announce },
      { run_id: run, title: "Call the electrician", source_capture_ids: [] },
    );
    await Promise.all(pending);
    expect((await messagesTo(mine)).map(messageBody)).toEqual(["Claude added a task: Call the electrician"]);
    expect(await messagesTo(mine)).toMatchObject([{ url: `/board?item=task:${result.id}` }]);
  });

  it("an email capture goes to everyone and names neither sender nor subject", async () => {
    const one = await addDevice(USER_1, 1);
    const two = await addDevice(USER_2, 2);
    const pending: Promise<void>[] = [];
    const result = await mutate(env.DB, SYSTEM_ACTOR, {
      entity: "capture",
      action: "create",
      values: {
        kind: "email",
        author_user_id: null,
        transcript_status: "pending",
        inbox_status: "new",
        email_subject: "Quote for the roof",
        email_from: "stranger@example.org",
        email_to_json: JSON.stringify(["planner@example.com"]),
        email_cc_json: "[]",
        email_participants_json: "[]",
        email_message_id: "<one@example.org>",
        email_sender_verified: 0,
      },
    });
    announcer(env, (work) => pending.push(work))(SYSTEM_ACTOR, [result]);
    await Promise.all(pending);

    for (const device of [one, two]) {
      expect(await messagesTo(device)).toEqual([
        { title: "Shared Planner", body: "New email in the Inbox", tag: "system-none-capture", url: "/inbox" },
      ]);
    }
  });

  it("a voice or text capture goes to the others, not to the person who made it", async () => {
    const mine = await addDevice(USER_1, 1);
    const theirs = await addDevice(USER_2, 2);
    const form = new FormData();
    form.set("kind", "text");
    form.set("text", "Remember the milk");
    await ok(asUser(USER_1).post("/api/captures", form));
    const voice = new FormData();
    voice.set("kind", "voice");
    voice.set("file", new File([new Uint8Array(32)], "note.webm", { type: "audio/webm" }));
    await ok(asUser(USER_1).post("/api/captures", voice));

    expect(await messagesTo(mine)).toEqual([]);
    expect((await messagesTo(theirs)).map(messageBody)).toEqual(["New text note in the Inbox", "New voice note in the Inbox"]);
    expect(await messagesTo(theirs)).toMatchObject([{ url: "/inbox" }, { url: "/inbox" }]);
  });
});

describe("what sends nothing", () => {
  it("edits, ticking off, reopening and archiving send nothing", async () => {
    await addDevice(USER_2, 2);
    const api = asUser(USER_1);
    const task = await ok(api.post<{ row: Task }>("/api/tasks", { title: "Book plumber" }));
    sent = [];
    await ok(api.patch(`/api/tasks/${task.row.id}`, { title: "Book the plumber", x: 100, y: 120 }));
    await ok(api.post(`/api/tasks/${task.row.id}/complete`));
    await ok(api.post(`/api/tasks/${task.row.id}/reopen`));
    await ok(api.post(`/api/tasks/${task.row.id}/archive`));
    expect(sent).toEqual([]);
  });

  it("a missing key sends nothing", async () => {
    await addDevice(USER_2, 2);
    env.VAPID_PRIVATE_KEY = "";
    await ok(asUser(USER_1).post("/api/tasks", { title: "Book plumber" }));
    expect(sent).toEqual([]);

    await setKeys();
    env.VAPID_PUBLIC_KEY = "";
    await ok(asUser(USER_1).post("/api/tasks", { title: "Book plumber" }));
    expect(sent).toEqual([]);
  });

  it("nobody else on a device means nothing is sent", async () => {
    await addDevice(USER_1, 1);
    await ok(asUser(USER_1).post("/api/tasks", { title: "Book plumber" }));
    expect(sent).toEqual([]);
  });
});

describe("what a device receives", () => {
  it("is signed for the push service and carries only title, body, tag and url", async () => {
    const theirs = await addDevice(USER_2, 2);
    await ok(asUser(USER_1).post("/api/tasks", { title: "Quote from stranger@example.org" }));
    const [request] = sent;
    expect(request?.authorization).toMatch(/^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]+$/);
    const [message] = await messagesTo(theirs);
    expect(Object.keys(message as object).sort()).toEqual(["body", "tag", "title", "url"]);
  });

  it("never holds an email address of anyone", async () => {
    await ok(asUser(USER_1).post(`/api/users/${USER_1}/emails`, { address: "person1@example.com" }));
    const theirs = await addDevice(USER_2, 2);
    await ok(asUser(USER_1).post("/api/tasks", { title: "Book plumber" }));
    const decrypted = JSON.stringify(await messagesTo(theirs));
    expect(decrypted).not.toContain("@");
    expect(decrypted).not.toContain("example.com");
  });

  it("cuts a long title at about 80 characters", async () => {
    const theirs = await addDevice(USER_2, 2);
    await ok(asUser(USER_1).post("/api/tasks", { title: "x".repeat(150) }));
    const [message] = await messagesTo(theirs);
    const title = messageBody(message).slice("Person 1 added a task: ".length);
    expect([...title]).toHaveLength(MAX_TITLE_CHARS);
    expect(title.endsWith("…")).toBe(true);
  });
});

describe("when delivery goes wrong", () => {
  it("a 404 or 410 deletes the device, and the others stay", async () => {
    await addDevice(USER_1, 1);
    const gone = await addDevice(USER_2, 2);
    const stale = await addDevice(USER_2, 3);
    const fine = await addDevice(USER_2, 4);
    answers.set(gone.endpoint, 410);
    answers.set(stale.endpoint, 404);
    await ok(asUser(USER_1).post("/api/tasks", { title: "Book plumber" }));

    const left = await listDevices(env.DB, USER_2);
    expect(left.map((d) => d.id)).toEqual([fine.id]);
    expect(left[0]?.last_ok_at).not.toBeNull();
    expect(await listDevices(env.DB, USER_1)).toHaveLength(1);
    // A gone device is not tried again.
    expect(sent.filter((s) => s.endpoint === gone.endpoint)).toHaveLength(1);
  });

  it("any other failure is tried once more, never deletes the device and never fails the write", async () => {
    const flaky = await addDevice(USER_2, 2);
    const down = await addDevice(USER_2, 3);
    answers.set(flaky.endpoint, 503);
    answers.set(down.endpoint, "down");
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);

    const result = await asUser(USER_1).post("/api/tasks", { title: "Book plumber" });
    expect(result.status).toBe(201);
    expect(sent.filter((s) => s.endpoint === flaky.endpoint)).toHaveLength(2);
    expect(sent.filter((s) => s.endpoint === down.endpoint)).toHaveLength(2);
    expect(await listDevices(env.DB, USER_2)).toHaveLength(2);

    // Counts only: no endpoint, key or text in the log.
    const lines = log.mock.calls.map((call) => call.join(" ")).filter((line) => line.startsWith("push:"));
    expect(lines).toEqual(["push: 0 sent, 0 gone, 2 failed"]);
  });

  it("a second attempt that works counts as sent", async () => {
    const theirs = await addDevice(USER_2, 2);
    let calls = 0;
    answers.set(theirs.endpoint, 500);
    const fetchMock = vi.mocked(globalThis.fetch);
    const original = fetchMock.getMockImplementation();
    fetchMock.mockImplementation(async (input, init) => {
      calls++;
      if (calls === 2) answers.set(theirs.endpoint, 201);
      return original ? original(input, init) : new Response(null, { status: 500 });
    });
    await ok(asUser(USER_1).post("/api/tasks", { title: "Book plumber" }));
    expect(calls).toBe(2);
    expect((await listDevices(env.DB, USER_2))[0]?.last_ok_at).not.toBeNull();
  });

  it("sends to a limited number of devices per batch", async () => {
    const people = [USER_2];
    let n = 0;
    for (const user of people) {
      for (let i = 0; i < 5; i++) await addDevice(user, ++n);
    }
    // Seed more devices straight into the table than the cap allows.
    const spare = await makeSubscription(endpointOf(900));
    const rows: PushTarget[] = [];
    for (let i = 0; i < MAX_DEVICES_PER_BATCH + 5; i++) {
      rows.push({ id: `01DEVICE${String(i).padStart(18, "0")}`, endpoint: endpointOf(1000 + i), p256dh: spare.p256dh, auth: spare.auth });
    }
    await env.DB.batch(
      rows.map((r) =>
        env.DB.prepare(
          `INSERT INTO push_devices (id, user_id, endpoint, p256dh, auth, user_agent_class, created_at) VALUES (?, ?, ?, ?, ?, 'other', ?)`,
        ).bind(r.id, USER_2, r.endpoint, r.p256dh, r.auth, new Date().toISOString()),
      ),
    );
    sent = [];
    await ok(asUser(USER_1).post("/api/tasks", { title: "Book plumber" }));
    expect(sent).toHaveLength(MAX_DEVICES_PER_BATCH);
  });
});
