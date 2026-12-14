import { describe, expect, it } from "vitest";
import { applyChanges, fromBootstrap, putRow } from "../../src/app/lib/state";
import {
  activeProjectList,
  archivedProjectList,
  filterTasks,
  groupByProject,
  parseProjectFilter,
  projectMatches,
  summariseProject,
} from "../../src/app/lib/projects";
import { bootstrap, changes, project, task } from "./app-fixtures";

const kitchen = project({ id: "PK", name: "Kitchen", sort_order: 1 });
const garden = project({ id: "PG", name: "Garden", sort_order: 0 });
const old = project({ id: "PO", name: "Old plans", archived_at: "2026-10-01T00:00:00.000Z" });
const projects = new Map([kitchen, garden, old].map((p) => [p.id, p]));

describe("projects in the app state", () => {
  it("keeps every project from the bootstrap, archived ones too", () => {
    const state = fromBootstrap(bootstrap({ projects: [kitchen, old] }));
    expect([...state.projects.keys()]).toEqual(["PK", "PO"]);
  });

  it("puts a changed project in, and keeps it when archived", () => {
    const state = fromBootstrap(bootstrap({ projects: [kitchen] }));
    const archived = { ...kitchen, archived_at: "2026-10-02T00:00:00.000Z" };
    const next = putRow(state, "project", archived);
    expect(next.projects.get("PK")).toBe(archived);
    expect(putRow(next, "project", archived)).toBe(next);
  });

  it("takes projects from the change feed", () => {
    const state = fromBootstrap(bootstrap());
    const next = applyChanges(state, changes({ projects: [garden] }));
    expect(next.projects.get("PG")).toBe(garden);
  });
});

describe("the project filter", () => {
  it("reads all, none or a known project from the address", () => {
    expect(parseProjectFilter(null, projects)).toBe("all");
    expect(parseProjectFilter("none", projects)).toBe("none");
    expect(parseProjectFilter("PK", projects)).toBe("PK");
    expect(parseProjectFilter("PO", projects)).toBe("PO");
    expect(parseProjectFilter("NO-SUCH-PROJECT", projects)).toBe("all");
  });

  it("lets through the tasks it asks for", () => {
    const tasks = [task({ id: "T1", project_id: "PK" }), task({ id: "T2", project_id: "PG" }), task({ id: "T3" })];
    expect(filterTasks(tasks, "all").map((t) => t.id)).toEqual(["T1", "T2", "T3"]);
    expect(filterTasks(tasks, "none").map((t) => t.id)).toEqual(["T3"]);
    expect(filterTasks(tasks, "PG").map((t) => t.id)).toEqual(["T2"]);
    expect(projectMatches(null, "none")).toBe(true);
    expect(projectMatches(undefined, "none")).toBe(true);
    expect(projectMatches("PK", "none")).toBe(false);
  });
});

describe("project lists and summaries", () => {
  it("orders active projects as arranged and archived ones by name", () => {
    expect(activeProjectList(projects).map((p) => p.id)).toEqual(["PG", "PK"]);
    expect(archivedProjectList(projects).map((p) => p.id)).toEqual(["PO"]);
  });

  it("counts open and done tasks and finds the next due date among the open ones", () => {
    const tasks = [
      task({ id: "T1", project_id: "PK", due_date: "2026-11-20" }),
      task({ id: "T2", project_id: "PK", due_date: "2026-11-05" }),
      task({ id: "T3", project_id: "PK", status: "done", due_date: "2026-10-01" }),
      task({ id: "T4", project_id: "PK" }),
      task({ id: "T5", project_id: "PG", due_date: "2026-10-30" }),
    ];
    const summary = summariseProject("PK", tasks);
    expect(summary).toMatchObject({ open: 3, done: 1, nextDue: "2026-11-05" });
    expect(summary.openTasks.map((t) => t.id)).toEqual(["T2", "T1", "T4"]);
    expect(summariseProject("PO", tasks)).toEqual({ open: 0, done: 0, nextDue: null, openTasks: [] });
  });

  it("groups tasks by project, archived projects after active ones and tasks in none last", () => {
    const tasks = [
      task({ id: "T1", project_id: "PK" }),
      task({ id: "T2" }),
      task({ id: "T3", project_id: "PO" }),
      task({ id: "T4", project_id: "PG" }),
      task({ id: "T5", project_id: "PK" }),
    ];
    const groups = groupByProject(tasks, projects);
    expect(groups.map((g) => [g.project?.id ?? null, g.tasks.map((t) => t.id)])).toEqual([
      ["PG", ["T4"]],
      ["PK", ["T1", "T5"]],
      ["PO", ["T3"]],
      [null, ["T2"]],
    ]);
    expect(groupByProject([], projects)).toEqual([]);
  });
});
