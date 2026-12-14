// /api/projects, a task's project_id, and the projects in the bootstrap and
// change feed (docs/testing-findings.md, item 7).

import { beforeEach, describe, expect, it } from "vitest";
import type { BootstrapResponse, ChangesResponse, MutationResponse, RevertResponse } from "../../src/shared/api";
import type { Project, TaskView } from "../../src/shared/types";
import { asUser, fails, ok, type TestApi } from "../helpers/api";
import { USER_1, USER_2, freshDb } from "../helpers/db";

let api: TestApi;

beforeEach(async () => {
  await freshDb();
  api = asUser(USER_1);
});

async function createProject(name: string, extra: Record<string, unknown> = {}): Promise<Project> {
  return (await ok(api.post<MutationResponse<Project>>("/api/projects", { name, colour_hex: "#1D4ED8", ...extra }))).row;
}

async function createTask(title: string, extra: Record<string, unknown> = {}): Promise<TaskView> {
  return (await ok(api.post<MutationResponse<TaskView>>("/api/tasks", { title, ...extra }))).row;
}

describe("/api/projects", () => {
  it("creates a project at the end of the list, with its colour in lower case", async () => {
    const first = await createProject("Kitchen", { description: "New tiles", due_date: "2026-12-01" });
    const second = await createProject("Garden");
    expect(first).toMatchObject({
      name: "Kitchen",
      colour_hex: "#1d4ed8",
      description: "New tiles",
      due_date: "2026-12-01",
      sort_order: 0,
      archived_at: null,
    });
    expect(second.sort_order).toBe(1);
    expect(second).toMatchObject({ description: null, due_date: null });
  });

  it("refuses a bad name, colour or date, and a name already in use", async () => {
    await createProject("Kitchen");
    await fails(api.post("/api/projects", { name: "  ", colour_hex: "#1d4ed8" }), 400);
    await fails(api.post("/api/projects", { name: "Garden", colour_hex: "blue" }), 400);
    await fails(api.post("/api/projects", { name: "Garden", colour_hex: "#1d4ed8", due_date: "2026-02-30" }), 400);
    await fails(api.post("/api/projects", { name: "Garden", colour_hex: "#1d4ed8", sort_order: 5 }), 400);
    const clash = await fails(api.post("/api/projects", { name: "kitchen", colour_hex: "#1d4ed8" }), 400);
    expect(clash.message).toContain('There is already a project called "Kitchen".');
  });

  it("renames, recolours and dates a project, and clears its date", async () => {
    const project = await createProject("Kitchen", { due_date: "2026-12-01" });
    const changed = await ok(
      api.patch<MutationResponse<Project>>(`/api/projects/${project.id}`, { name: "Kitchen rebuild", colour_hex: "#DC2626", due_date: null }),
    );
    expect(changed.row).toMatchObject({ name: "Kitchen rebuild", colour_hex: "#dc2626", due_date: null });
    expect(changed.event?.before).toEqual({ name: "Kitchen", colour_hex: "#1d4ed8", due_date: "2026-12-01" });
    await fails(api.patch("/api/projects/NO-SUCH-PROJECT", { name: "x" }), 404);
  });

  it("archives and unarchives, and keeps the tasks in an archived project", async () => {
    const project = await createProject("Kitchen");
    const task = await createTask("Order tiles", { project_id: project.id });
    const archived = await ok(api.post<MutationResponse<Project>>(`/api/projects/${project.id}/archive`));
    expect(archived.row.archived_at).not.toBeNull();
    const board = await ok(api.get<BootstrapResponse>("/api/bootstrap"));
    expect(board.projects.map((p) => [p.name, p.archived_at !== null])).toEqual([["Kitchen", true]]);
    expect(board.tasks.find((t) => t.id === task.id)?.project_id).toBe(project.id);

    const back = await ok(api.post<MutationResponse<Project>>(`/api/projects/${project.id}/unarchive`));
    expect(back.row.archived_at).toBeNull();
  });

  it("can have a change reverted from the history", async () => {
    const project = await createProject("Kitchen");
    const renamed = await ok(api.patch<MutationResponse<Project>>(`/api/projects/${project.id}`, { name: "Bathroom" }));
    const reverted = await ok(api.post<RevertResponse>(`/api/events/${renamed.event?.id}/revert`));
    expect(reverted.reverted).toBe(1);
    expect((await ok(api.get<BootstrapResponse>("/api/bootstrap"))).projects[0]?.name).toBe("Kitchen");
  });
});

describe("a task's project over the API", () => {
  it("is set on creation, changed, cleared and refused when unknown or archived", async () => {
    const kitchen = await createProject("Kitchen");
    const garden = await createProject("Garden");
    const task = await createTask("Order tiles", { project_id: kitchen.id });
    expect(task.project_id).toBe(kitchen.id);
    expect((await createTask("Plain")).project_id).toBeNull();

    const moved = await ok(api.patch<MutationResponse<TaskView>>(`/api/tasks/${task.id}`, { project_id: garden.id }));
    expect(moved.row.project_id).toBe(garden.id);
    expect(moved.event?.before).toEqual({ project_id: kitchen.id });
    const cleared = await ok(api.patch<MutationResponse<TaskView>>(`/api/tasks/${task.id}`, { project_id: null }));
    expect(cleared.row.project_id).toBeNull();

    await fails(api.post("/api/tasks", { title: "x", project_id: "NO-SUCH-PROJECT" }), 400);
    await ok(api.post(`/api/projects/${garden.id}/archive`));
    const archived = await fails(api.patch(`/api/tasks/${task.id}`, { project_id: garden.id }), 400);
    expect(archived.message).toContain("That project has been archived.");
    await fails(api.post("/api/tasks", { title: "x", project_id: garden.id }), 400);
  });

  it("lets either person file a task under a project", async () => {
    const project = await createProject("Kitchen");
    const task = await createTask("Order tiles");
    const other = await ok(
      asUser(USER_2).patch<MutationResponse<TaskView>>(`/api/tasks/${task.id}`, { project_id: project.id }),
    );
    expect(other.event?.actor_user_id).toBe(USER_2);
  });
});

describe("projects in the bootstrap and the change feed", () => {
  it("lists every project, archived ones too, in their order", async () => {
    await createProject("Kitchen");
    const old = await createProject("Old plans");
    await ok(api.post(`/api/projects/${old.id}/archive`));
    const board = await ok(api.get<BootstrapResponse>("/api/bootstrap"));
    expect(board.projects.map((p) => p.name)).toEqual(["Kitchen", "Old plans"]);
    expect(board.projects[1]?.archived_at).not.toBeNull();
  });

  it("delivers a project that changed since the cursor", async () => {
    const project = await createProject("Kitchen");
    const { cursor } = await ok(api.get<BootstrapResponse>("/api/bootstrap"));
    await ok(api.patch(`/api/projects/${project.id}`, { name: "Kitchen rebuild" }));
    const changes = await ok(api.get<ChangesResponse>(`/api/changes?since=${cursor}`));
    expect(changes.projects.map((p) => p.name)).toEqual(["Kitchen rebuild"]);
    expect(changes.events.map((e) => e.entity_type)).toEqual(["project"]);
  });
});
