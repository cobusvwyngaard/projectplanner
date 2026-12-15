// The Doing stage and the lane order of tasks (docs/board-redesign.md section 3):
// doing_at and rank are task fields written through mutate(), with events, and
// restored by revert. Claude can read a task's stage but never set it.

import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MutationResponse } from "../../src/shared/api";
import type { TaskView } from "../../src/shared/types";
import { getBoard } from "../../src/worker/mcp/tools/read";
import { updateTask } from "../../src/worker/mcp/tools/writes";
import { claudeActor, humanActor } from "../../src/worker/mutate/actor";
import { mutate } from "../../src/worker/mutate/index";
import { revertEvent } from "../../src/worker/mutate/revert";
import { asUser, fails, ok } from "../helpers/api";
import { USER_1, USER_2, eventsFor, freshDb, openRun } from "../helpers/db";

const human1 = humanActor(USER_1);
const api = asUser(USER_1);
const now = new Date("2026-12-15T10:00:00.000Z");
let db: D1Database;

beforeEach(async () => {
  db = await freshDb();
});

type TaskResponse = MutationResponse<TaskView>;

async function newTask(title: string): Promise<string> {
  const created = await ok(api.post<TaskResponse>("/api/tasks", { title }));
  return created.row.id;
}

async function stored(id: string): Promise<{ doing_at: string | null; rank: number | null; status: string; done_at: string | null }> {
  const row = await db.prepare("SELECT doing_at, rank, status, done_at FROM tasks WHERE id = ?").bind(id).first<{
    doing_at: string | null;
    rank: number | null;
    status: string;
    done_at: string | null;
  }>();
  if (row === null) throw new Error("No such task");
  return row;
}

async function waitsFor(before: string, after: string): Promise<void> {
  await mutate(db, human1, {
    entity: "link",
    action: "link",
    depends: { before: { type: "task", id: before }, after: { type: "task", id: after } },
  });
}

describe("doing", () => {
  it("is set and cleared with PATCH doing", async () => {
    const id = await newTask("Sand the table");
    expect(await stored(id)).toMatchObject({ doing_at: null, rank: null });

    const started = await ok(api.patch<TaskResponse>(`/api/tasks/${id}`, { doing: true }));
    expect(started.row.doing_at).not.toBeNull();
    expect((await stored(id)).doing_at).toBe(started.row.doing_at);

    const again = await ok(api.patch<TaskResponse>(`/api/tasks/${id}`, { doing: true }));
    expect(again.event).toBeNull();
    expect((await stored(id)).doing_at).toBe(started.row.doing_at);

    const stopped = await ok(api.patch<TaskResponse>(`/api/tasks/${id}`, { doing: false }));
    expect(stopped.row.doing_at).toBeNull();
    expect((await stored(id)).doing_at).toBeNull();
  });

  it("is cleared when the task is ticked off, in the same event", async () => {
    const id = await newTask("Paint the door");
    await ok(api.patch<TaskResponse>(`/api/tasks/${id}`, { doing: true }));
    const done = await ok(api.patch<TaskResponse>(`/api/tasks/${id}`, { status: "done" }));
    expect(done.row.doing_at).toBeNull();
    expect(done.event?.action).toBe("complete");
    expect(done.event?.before).toMatchObject({ status: "open" });
    expect(done.event?.before?.doing_at).toEqual(expect.any(String));
    expect(done.event?.after).toMatchObject({ status: "done", doing_at: null });
    expect(await stored(id)).toMatchObject({ status: "done", doing_at: null });
  });

  it("is cleared when the task is completed with the complete endpoint", async () => {
    const id = await newTask("Hang the shelf");
    await ok(api.patch<TaskResponse>(`/api/tasks/${id}`, { doing: true }));
    await ok(api.post<TaskResponse>(`/api/tasks/${id}/complete`));
    expect((await stored(id)).doing_at).toBeNull();
  });

  it("stays null when a done task is reopened", async () => {
    const id = await newTask("Oil the hinges");
    await ok(api.patch<TaskResponse>(`/api/tasks/${id}`, { doing: true }));
    await ok(api.post<TaskResponse>(`/api/tasks/${id}/complete`));
    const reopened = await ok(api.post<TaskResponse>(`/api/tasks/${id}/reopen`));
    expect(reopened.row.doing_at).toBeNull();
    expect((await stored(id)).doing_at).toBeNull();
  });

  it("is left alone when a task is archived", async () => {
    const id = await newTask("Check the gutters");
    const started = await ok(api.patch<TaskResponse>(`/api/tasks/${id}`, { doing: true }));
    await ok(api.post<TaskResponse>(`/api/tasks/${id}/archive`));
    expect((await stored(id)).doing_at).toBe(started.row.doing_at);
  });

  it("cannot be set on a task that is done", async () => {
    const id = await newTask("Sweep the stoep");
    await ok(api.post<TaskResponse>(`/api/tasks/${id}/complete`));
    const error = await fails(api.patch(`/api/tasks/${id}`, { doing: true }), 400);
    expect(error.message).toBe("A task that is done cannot be started.");
    expect((await stored(id)).doing_at).toBeNull();
  });

  it("refuses a value that is not true or false", async () => {
    const id = await newTask("Wash the car");
    await fails(api.patch(`/api/tasks/${id}`, { doing: "yes" }), 400);
    await fails(api.patch(`/api/tasks/${id}`, { doing_at: "2026-12-15T08:00:00.000Z" }), 400);
    expect((await stored(id)).doing_at).toBeNull();
  });

  it("warns, without refusing, when started while waiting for an open task", async () => {
    const first = await newTask("Book plumber");
    const second = await newTask("Fix the sink");
    await waitsFor(first, second);
    const started = await ok(api.patch<TaskResponse>(`/api/tasks/${second}`, { doing: true }));
    expect(started.warnings).toEqual(['Waits for "Book plumber", which is not done yet.']);
    expect((await stored(second)).doing_at).not.toBeNull();

    const free = await ok(api.patch<TaskResponse>(`/api/tasks/${first}`, { doing: true }));
    expect(free.warnings).toBeUndefined();
  });

  it("names who changed it and carries before and after, and logs no titles", async () => {
    const spies = [vi.spyOn(console, "log"), vi.spyOn(console, "warn"), vi.spyOn(console, "error"), vi.spyOn(console, "info")];
    const id = await newTask("Secret garden plan");
    const started = await ok(asUser(USER_2).patch<TaskResponse>(`/api/tasks/${id}`, { doing: true }));
    const events = await eventsFor("task", id);
    const event = events[events.length - 1];
    expect(event).toMatchObject({
      action: "update",
      actor_kind: "human",
      actor_user_id: USER_2,
      before: { doing_at: null },
      after: { doing_at: started.row.doing_at },
    });
    const logged = spies.flatMap((spy) => spy.mock.calls.map((call) => JSON.stringify(call))).join("\n");
    expect(logged).not.toContain("Secret garden plan");
    vi.restoreAllMocks();
  });
});

describe("rank", () => {
  it("round trips, including fractions and null", async () => {
    const id = await newTask("Order tiles");
    const set = await ok(api.patch<TaskResponse>(`/api/tasks/${id}`, { rank: 1536.5 }));
    expect(set.row.rank).toBe(1536.5);
    expect((await stored(id)).rank).toBe(1536.5);
    const cleared = await ok(api.patch<TaskResponse>(`/api/tasks/${id}`, { rank: null }));
    expect(cleared.row.rank).toBeNull();
    expect((await stored(id)).rank).toBeNull();
  });

  it("records one event with before and after", async () => {
    const id = await newTask("Order tiles");
    await ok(api.patch<TaskResponse>(`/api/tasks/${id}`, { rank: 1024 }));
    const moved = await ok(api.patch<TaskResponse>(`/api/tasks/${id}`, { rank: 2048 }));
    expect(moved.event).toMatchObject({ action: "update", before: { rank: 1024 }, after: { rank: 2048 } });
  });

  it("refuses a rank that is not a number, not finite or out of range", async () => {
    const id = await newTask("Order tiles");
    await fails(api.patch(`/api/tasks/${id}`, { rank: "first" }), 400);
    await fails(api.patch(`/api/tasks/${id}`, { rank: 1_000_001 }), 400);
    await fails(api.patch(`/api/tasks/${id}`, { rank: -1_000_001 }), 400);
    await fails(api.patch(`/api/tasks/${id}`, `{"rank": 1e999}`), 400);
    expect((await stored(id)).rank).toBeNull();
  });
});

describe("revert", () => {
  it("restores the previous doing_at after a stage change", async () => {
    const id = await newTask("Fit the lock");
    const started = await ok(api.patch<TaskResponse>(`/api/tasks/${id}`, { doing: true }));
    await revertEvent(db, human1, String(started.event?.id));
    expect((await stored(id)).doing_at).toBeNull();
  });

  it("restores Doing when a tick-off is reverted", async () => {
    const id = await newTask("Fit the lock");
    const started = await ok(api.patch<TaskResponse>(`/api/tasks/${id}`, { doing: true }));
    const done = await ok(api.patch<TaskResponse>(`/api/tasks/${id}`, { status: "done" }));
    await revertEvent(db, human1, String(done.event?.id));
    expect(await stored(id)).toMatchObject({ status: "open", doing_at: started.row.doing_at, done_at: null });
  });

  it("restores the previous rank after a rank change", async () => {
    const id = await newTask("Fit the lock");
    await ok(api.patch<TaskResponse>(`/api/tasks/${id}`, { rank: 1024 }));
    const moved = await ok(api.patch<TaskResponse>(`/api/tasks/${id}`, { rank: 2048 }));
    await revertEvent(db, human1, String(moved.event?.id));
    expect((await stored(id)).rank).toBe(1024);
  });
});

describe("get_board stage", () => {
  it("is waiting, ready, doing or done for each task", async () => {
    const waiting = await newTask("Waiting task");
    const blocker = await newTask("Blocker");
    const doing = await newTask("Doing task");
    const done = await newTask("Done task");
    await waitsFor(blocker, waiting);
    await ok(api.patch(`/api/tasks/${doing}`, { doing: true }));
    await ok(api.post(`/api/tasks/${done}/complete`));

    const board = await getBoard({ db, userId: USER_1, now }, { include_done: true });
    const stages = Object.fromEntries(board.tasks.map((t) => [t.title, t.stage]));
    expect(stages).toEqual({
      "Waiting task": "waiting",
      Blocker: "ready",
      "Doing task": "doing",
      "Done task": "done",
    });
  });

  it("keeps a started task in doing while it waits, and ignores done and archived prerequisites", async () => {
    const blocker = await newTask("Blocker");
    const started = await newTask("Started");
    const finishedFirst = await newTask("Finished first");
    const gone = await newTask("Gone");
    const afterFinished = await newTask("After finished");
    const afterGone = await newTask("After gone");
    await waitsFor(blocker, started);
    await waitsFor(finishedFirst, afterFinished);
    await waitsFor(gone, afterGone);
    await ok(api.patch(`/api/tasks/${started}`, { doing: true }));
    await ok(api.post(`/api/tasks/${finishedFirst}/complete`));
    await ok(api.post(`/api/tasks/${gone}/archive`));

    const board = await getBoard({ db, userId: USER_1, now }, {});
    const stages = Object.fromEntries(board.tasks.map((t) => [t.title, t.stage]));
    expect(stages).toMatchObject({ Started: "doing", "After finished": "ready", "After gone": "ready" });
  });

  it("is not changed by a filter that hides the prerequisite", async () => {
    const project = await ok(api.post<{ row: { id: string } }>("/api/projects", { name: "Kitchen", colour_hex: "#1d4ed8" }));
    const blocker = await newTask("Blocker");
    const waiting = await ok(api.post<TaskResponse>("/api/tasks", { title: "Waiting", project_id: project.row.id }));
    await waitsFor(blocker, waiting.row.id);
    const board = await getBoard({ db, userId: USER_1, now }, { project: project.row.id });
    expect(board.tasks.map((t) => t.stage)).toEqual(["waiting"]);
  });
});

describe("Claude cannot set the stage or the rank", () => {
  it("refuses doing and rank in update_task at the writable-field list", async () => {
    const id = await newTask("Plan the party");
    const run = await openRun(USER_1, { startedAt: now.toISOString() });
    await expect(
      mutate(
        db,
        claudeActor(USER_1, run),
        { entity: "task", action: "update", id, patch: { doing_at: "2026-12-15T08:00:00.000Z" } },
        { now },
      ),
    ).rejects.toThrow('Field "doing_at" cannot be set on a task.');
    await expect(
      mutate(
        db,
        claudeActor(USER_1, run),
        { entity: "task", action: "update", id, patch: { rank: 5 } },
        { now },
      ),
    ).rejects.toThrow('Field "rank" cannot be set on a task.');
    expect(await stored(id)).toMatchObject({ doing_at: null, rank: null });
  });

  it("still lets Claude tick a started task off, which clears Doing", async () => {
    const id = await newTask("Plan the party");
    await ok(api.patch(`/api/tasks/${id}`, { doing: true }));
    const run = await openRun(USER_1, { startedAt: now.toISOString() });
    await updateTask({ db, userId: USER_1, now }, { run_id: run, id, patch: { status: "done" }, source_capture_ids: [] });
    expect(await stored(id)).toMatchObject({ status: "done", doing_at: null });
  });
});
