// Projects (docs/testing-findings.md, item 7): a grouping like a label, with at
// most one project per task. Written through mutate() like every other row.

import { applyD1Migrations, reset } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { ForbiddenError, ValidationError } from "../../src/worker/lib/errors";
import { claudeActor, humanActor } from "../../src/worker/mutate/actor";
import { mutate } from "../../src/worker/mutate/index";
import { revertEvent } from "../../src/worker/mutate/revert";
import { USER_1, USER_2, eventsFor, freshDb, openRun } from "../helpers/db";

const human = humanActor(USER_1);
let db: D1Database;

beforeEach(async () => {
  db = await freshDb();
});

async function newProject(name = "Kitchen") {
  return mutate(db, human, {
    entity: "project",
    action: "create",
    values: { name, colour_hex: "#1d4ed8", sort_order: 0 },
  });
}

async function newTask(values: Record<string, string | null> = {}) {
  return mutate(db, human, { entity: "task", action: "create", values: { title: "Order tiles", ...values } });
}

describe("migration 0004", () => {
  it("keeps existing tasks and gives them no project", async () => {
    await reset();
    await applyD1Migrations(
      env.DB,
      env.TEST_MIGRATIONS.filter((m) => m.name < "0004"),
    );
    await env.DB
      .prepare(
        `INSERT INTO tasks (id, title, detail, status, created_at, updated_at)
         VALUES ('01TASK0000000000000000001', 'Old task', 'kept', 'open', '2026-10-01T00:00:00.000Z', '2026-10-01T00:00:00.000Z')`,
      )
      .run();
    const before = await env.DB.prepare(`SELECT * FROM tasks`).first<Record<string, unknown>>();

    await applyD1Migrations(
      env.DB,
      env.TEST_MIGRATIONS.filter((m) => m.name.startsWith("0004")),
    );

    const after = await env.DB.prepare(`SELECT * FROM tasks`).first<Record<string, unknown>>();
    for (const [column, value] of Object.entries(before ?? {})) expect(after?.[column], column).toEqual(value);
    expect(after?.project_id).toBeNull();
    expect(await env.DB.prepare(`SELECT COUNT(*) AS n FROM projects`).first("n")).toBe(0);
  });

  it("refuses a colour that is not #rrggbb", async () => {
    await expect(
      db
        .prepare(`INSERT INTO projects (id, name, colour_hex, created_at) VALUES ('P', 'x', 'blue', '2026-10-01T00:00:00.000Z')`)
        .run(),
    ).rejects.toThrow(/CHECK/);
  });
});

describe("projects", () => {
  it("are created with an event carrying the whole row", async () => {
    const { id, row, event } = await newProject();
    expect(row).toMatchObject({ name: "Kitchen", colour_hex: "#1d4ed8", description: null, due_date: null, archived_at: null });
    expect(event).toMatchObject({ action: "create", actor_kind: "human", entity_type: "project", entity_id: id, before: null });
    expect(event?.after).toMatchObject({ name: "Kitchen", colour_hex: "#1d4ed8" });
  });

  it("are renamed, recoloured and dated, recording only what changed", async () => {
    const { id } = await newProject();
    const { event } = await mutate(db, humanActor(USER_2), {
      entity: "project",
      action: "update",
      id,
      patch: { name: "Kitchen rebuild", colour_hex: "#dc2626", due_date: "2026-12-01", description: "New tiles and taps" },
    });
    expect(event?.before).toEqual({ name: "Kitchen", colour_hex: "#1d4ed8", due_date: null, description: null });
    expect(event?.after).toEqual({
      name: "Kitchen rebuild",
      colour_hex: "#dc2626",
      due_date: "2026-12-01",
      description: "New tiles and taps",
    });
  });

  it("are archived and unarchived", async () => {
    const { id } = await newProject();
    const archived = await mutate(db, human, { entity: "project", action: "archive", id });
    expect(archived.event?.action).toBe("archive");
    expect(archived.row.archived_at).not.toBeNull();
    const back = await mutate(db, human, { entity: "project", action: "unarchive", id });
    expect(back.event?.after).toEqual({ archived_at: null });
  });

  it("have their changes reverted through the revert path", async () => {
    const { id } = await newProject();
    const renamed = await mutate(db, human, { entity: "project", action: "update", id, patch: { name: "Bathroom" } });
    const outcome = await revertEvent(db, human, renamed.event?.id ?? "");
    expect(outcome.reverted).toBe(1);
    expect(await db.prepare(`SELECT name FROM projects WHERE id = ?`).bind(id).first("name")).toBe("Kitchen");
    const events = await eventsFor("project", id);
    expect(events.map((e) => e.action)).toEqual(["create", "update", "revert"]);

    const created = events[0];
    await revertEvent(db, human, created?.id ?? "", { confirm: true });
    expect((await db.prepare(`SELECT archived_at FROM projects WHERE id = ?`).bind(id).first("archived_at")) !== null).toBe(true);
  });

  it("cannot be written by Claude", async () => {
    const { id } = await newProject();
    const claude = claudeActor(USER_1, await openRun(USER_1));
    await expect(
      mutate(db, claude, { entity: "project", action: "create", values: { name: "x", colour_hex: "#ffffff" } }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(
      mutate(db, claude, { entity: "project", action: "update", id, patch: { name: "x" } }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    await expect(mutate(db, claude, { entity: "project", action: "archive", id })).rejects.toBeInstanceOf(ForbiddenError);
    expect(await db.prepare(`SELECT name FROM projects WHERE id = ?`).bind(id).first("name")).toBe("Kitchen");
  });
});

describe("a task's project", () => {
  it("is set and cleared by a person, with events", async () => {
    const project = await newProject();
    const task = await newTask({ project_id: project.id });
    expect(task.row.project_id).toBe(project.id);
    const other = await newProject("Garden");
    const moved = await mutate(db, human, { entity: "task", action: "update", id: task.id, patch: { project_id: other.id } });
    expect(moved.event?.before).toEqual({ project_id: project.id });
    expect(moved.event?.after).toEqual({ project_id: other.id });
    const cleared = await mutate(db, human, { entity: "task", action: "update", id: task.id, patch: { project_id: null } });
    expect(cleared.event?.after).toEqual({ project_id: null });
    expect(await db.prepare(`SELECT project_id FROM tasks WHERE id = ?`).bind(task.id).first("project_id")).toBeNull();
  });

  it("is set and cleared by Claude too", async () => {
    const project = await newProject();
    const claude = claudeActor(USER_1, await openRun(USER_1));
    const task = await mutate(db, claude, { entity: "task", action: "create", values: { title: "Pick taps", project_id: project.id } });
    expect(task.row.project_id).toBe(project.id);
    expect(task.event?.actor_kind).toBe("claude");
    const cleared = await mutate(db, claude, { entity: "task", action: "update", id: task.id, patch: { project_id: null } });
    expect(cleared.row.project_id).toBeNull();
  });

  it("can be put back by reverting the change", async () => {
    const project = await newProject();
    const task = await newTask({ project_id: project.id });
    const cleared = await mutate(db, human, { entity: "task", action: "update", id: task.id, patch: { project_id: null } });
    await revertEvent(db, human, cleared.event?.id ?? "");
    expect(await db.prepare(`SELECT project_id FROM tasks WHERE id = ?`).bind(task.id).first("project_id")).toBe(project.id);
  });

  it("is refused when the project is unknown", async () => {
    const task = await newTask();
    await expect(newTask({ project_id: "NO-SUCH-PROJECT" })).rejects.toBeInstanceOf(ValidationError);
    await expect(
      mutate(db, human, { entity: "task", action: "update", id: task.id, patch: { project_id: "NO-SUCH-PROJECT" } }),
    ).rejects.toBeInstanceOf(ValidationError);
  });

  it("is refused when the project is archived, though a task may keep one", async () => {
    const project = await newProject();
    const task = await newTask({ project_id: project.id });
    await mutate(db, human, { entity: "project", action: "archive", id: project.id });

    await expect(newTask({ project_id: project.id })).rejects.toBeInstanceOf(ValidationError);
    const spare = await newTask();
    await expect(
      mutate(db, human, { entity: "task", action: "update", id: spare.id, patch: { project_id: project.id } }),
    ).rejects.toBeInstanceOf(ValidationError);
    const claude = claudeActor(USER_1, await openRun(USER_1));
    await expect(
      mutate(db, claude, { entity: "task", action: "update", id: spare.id, patch: { project_id: project.id } }),
    ).rejects.toBeInstanceOf(ValidationError);

    // The task that was in the project keeps it, and can still be edited.
    const edited = await mutate(db, human, { entity: "task", action: "update", id: task.id, patch: { title: "Order more tiles", project_id: project.id } });
    expect(edited.row.project_id).toBe(project.id);
    expect(edited.event?.after).toEqual({ title: "Order more tiles" });
  });

  it("stays on the task when its project is archived", async () => {
    const project = await newProject();
    const task = await newTask({ project_id: project.id });
    await mutate(db, human, { entity: "project", action: "archive", id: project.id });
    expect(await db.prepare(`SELECT project_id, archived_at FROM tasks WHERE id = ?`).bind(task.id).first()).toEqual({
      project_id: project.id,
      archived_at: null,
    });
    expect(await eventsFor("task", task.id)).toHaveLength(1);
  });
});

