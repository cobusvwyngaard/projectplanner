// /api/projects: create, edit, archive and unarchive projects. A project is a
// grouping of tasks; which tasks are in it is set on the task (/api/tasks).

import { Hono } from "hono";
import { z } from "zod";
import { getRow } from "../board/queries";
import { checkProjectNameFree, fields } from "../board/validation";
import type { AppBindings } from "../env";
import { NotFoundError } from "../lib/errors";
import { jsonBody } from "../lib/http";
import { mutate } from "../mutate/index";
import { actorOf, announceFrom, mutationResponse, toRow } from "./request";

const projectFields = {
  colour_hex: fields.colour,
  description: fields.text.nullable(),
  due_date: fields.dueDate,
};

const createProject = z.strictObject({
  name: fields.projectName,
  colour_hex: projectFields.colour_hex,
  description: projectFields.description.optional(),
  due_date: projectFields.due_date.optional(),
});
const updateProject = z.strictObject({
  name: fields.projectName.optional(),
  colour_hex: projectFields.colour_hex.optional(),
  description: projectFields.description.optional(),
  due_date: projectFields.due_date.optional(),
});

async function requireProject(db: D1Database, id: string) {
  const project = await getRow(db, "project", id);
  if (!project) throw new NotFoundError(`No project with id ${id}.`);
  return project;
}

export const projectsRouter = new Hono<AppBindings>()
  .post("/", async (c) => {
    const db = c.env.DB;
    const body = await jsonBody(c, createProject);
    await checkProjectNameFree(db, body.name);
    // New projects go to the end of the list.
    const last = await db.prepare(`SELECT MAX(sort_order) AS n FROM projects`).first<{ n: number | null }>();
    const result = await mutate(db, actorOf(c), {
      entity: "project",
      action: "create",
      values: toRow({ ...body, sort_order: (last?.n ?? -1) + 1 }),
    });
    announceFrom(c, [result]);
    return c.json(mutationResponse("project", result), 201);
  })
  .patch("/:id", async (c) => {
    const db = c.env.DB;
    const id = c.req.param("id");
    const body = await jsonBody(c, updateProject);
    const project = await requireProject(db, id);
    if (body.name !== undefined && project.archived_at === null) await checkProjectNameFree(db, body.name, id);
    const result = await mutate(db, actorOf(c), { entity: "project", action: "update", id, patch: toRow(body) });
    return c.json(mutationResponse("project", result));
  })
  .post("/:id/archive", async (c) => {
    const db = c.env.DB;
    const id = c.req.param("id");
    await requireProject(db, id);
    const result = await mutate(db, actorOf(c), { entity: "project", action: "archive", id });
    return c.json(mutationResponse("project", result));
  })
  .post("/:id/unarchive", async (c) => {
    const db = c.env.DB;
    const id = c.req.param("id");
    const project = await requireProject(db, id);
    if (project.archived_at !== null) await checkProjectNameFree(db, project.name, id);
    const result = await mutate(db, actorOf(c), { entity: "project", action: "unarchive", id });
    return c.json(mutationResponse("project", result));
  });
