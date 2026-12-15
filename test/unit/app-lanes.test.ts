import { describe, expect, it } from "vitest";
import { DONE_WINDOW_DAYS, doneCutoff, lanesModel, linkedTaskCounts, parsePerson, planMove, type LanesInput, type LanesModel } from "../../src/app/lib/lanes";
import type { Link, NoteView, Project, TaskView } from "../../src/shared/types";
import { RANK_STEP } from "../../src/shared/stage";
import { ME, OTHER, link, note, project, task } from "./app-fixtures";

const NOW = new Date("2026-10-14T10:00:00.000Z");

/** `before` must be done first, then `after`. */
function dep(id: string, before: string, after: string): Link {
  return link({ id, a_type: "task", a_id: before, b_type: "task", b_id: after, direction: "a_to_b" });
}

function build(
  tasks: TaskView[],
  over: Partial<Omit<LanesInput, "tasks" | "projects" | "notes">> & { links?: Link[]; projects?: Project[]; notes?: NoteView[] } = {},
): LanesModel {
  const { projects = [], notes = [], links = [], ...rest } = over;
  return lanesModel({
    tasks: new Map(tasks.map((t) => [t.id, t])),
    links,
    notes: new Map(notes.map((n) => [n.id, n])),
    projects: new Map(projects.map((p) => [p.id, p])),
    me: ME.id,
    person: "everyone",
    project: "all",
    grouped: false,
    now: NOW,
    showOlderDone: false,
    ...rest,
  });
}

const ids = (model: LanesModel, stage: "waiting" | "ready" | "doing" | "done", row = 0) =>
  model.rows[row]?.lanes[stage].tasks.map((t) => t.task.id) ?? [];

describe("stages", () => {
  it("puts each task in the lane its stage names", () => {
    const model = build([
      task({ id: "P", status: "open" }),
      task({ id: "W" }),
      task({ id: "R" }),
      task({ id: "D", doing_at: "2026-10-13T08:00:00.000Z" }),
      task({ id: "X", status: "done", done_at: "2026-10-13T08:00:00.000Z" }),
    ], { links: [dep("L1", "P", "W")] });
    expect(ids(model, "waiting")).toEqual(["W"]);
    expect(ids(model, "ready").sort()).toEqual(["P", "R"]);
    expect(ids(model, "doing")).toEqual(["D"]);
    expect(ids(model, "done")).toEqual(["X"]);
    expect(model.counts).toEqual({ waiting: 1, ready: 2, doing: 1, done: 1 });
    expect(model.readyNow).toBe(2);
  });

  it("keeps a task that is doing but still waiting in Doing, with what it waits for", () => {
    const model = build([task({ id: "P" }), task({ id: "D", doing_at: "2026-10-13T08:00:00.000Z" })], { links: [dep("L1", "P", "D")] });
    expect(ids(model, "doing")).toEqual(["D"]);
    expect(ids(model, "waiting")).toEqual([]);
    expect(model.rows[0]?.lanes.doing.tasks[0]?.waitsFor.map((t) => t.id)).toEqual(["P"]);
  });

  it("does not count done or archived prerequisites", () => {
    const model = build(
      [
        task({ id: "DONE", status: "done", done_at: "2026-10-13T08:00:00.000Z" }),
        task({ id: "GONE", archived_at: "2026-10-01T00:00:00.000Z" }),
        task({ id: "A" }),
        task({ id: "B" }),
      ],
      { links: [dep("L1", "DONE", "A"), dep("L2", "GONE", "B")] },
    );
    expect(ids(model, "ready").sort()).toEqual(["A", "B"]);
    expect(ids(model, "waiting")).toEqual([]);
  });

  it("leaves archived tasks off the board", () => {
    const model = build([task({ id: "A", archived_at: "2026-10-01T00:00:00.000Z" }), task({ id: "B" })]);
    expect(ids(model, "ready")).toEqual(["B"]);
  });

  it("counts how many open tasks wait for a task, and its linked notes", () => {
    const model = build(
      [task({ id: "P" }), task({ id: "A" }), task({ id: "B" }), task({ id: "C", status: "done", done_at: "2026-10-13T08:00:00.000Z" })],
      {
        links: [
          dep("L1", "P", "A"),
          dep("L2", "P", "B"),
          dep("L3", "P", "C"),
          link({ id: "L4", a_type: "note", a_id: "N1", b_type: "task", b_id: "P" }),
          link({ id: "L5", a_type: "note", a_id: "N2", b_type: "task", b_id: "P" }),
        ],
        notes: [note({ id: "N1" }), note({ id: "N2", archived_at: "2026-10-01T00:00:00.000Z" })],
      },
    );
    const p = model.rows[0]?.lanes.ready.tasks.find((t) => t.task.id === "P");
    expect(p?.neededFor).toBe(2);
    expect(p?.notes).toBe(1);
  });
});

describe("order inside a lane", () => {
  it("puts ranked tasks first by rank, then the rest by due date, depth, then creation", () => {
    const model = build([
      task({ id: "a-late", due_date: "2026-11-01" }),
      task({ id: "b-none-new", created_at: "2026-10-12T00:00:00.000Z" }),
      task({ id: "c-none-old", created_at: "2026-10-01T00:00:00.000Z" }),
      task({ id: "d-soon", due_date: "2026-10-20" }),
      task({ id: "e-rank2", rank: 2048 }),
      task({ id: "f-rank1", rank: 1024 }),
    ]);
    expect(ids(model, "ready")).toEqual(["f-rank1", "e-rank2", "d-soon", "a-late", "c-none-old", "b-none-new"]);
  });

  it("breaks a due-date tie by dependency depth", () => {
    const model = build(
      [task({ id: "deep" }), task({ id: "mid" }), task({ id: "top" })],
      { links: [dep("L1", "top", "mid"), dep("L2", "mid", "deep")] },
    );
    // All three wait or are ready in different lanes; depth only matters inside one lane.
    expect(ids(model, "ready")).toEqual(["top"]);
    expect(ids(model, "waiting")).toEqual(["mid", "deep"]);
  });

  it("never sorts a prerequisite below a task that waits for it, even with an earlier due date", () => {
    const doing = "2026-10-13T08:00:00.000Z";
    const model = build(
      [
        task({ id: "after", doing_at: doing, due_date: "2026-10-15" }),
        task({ id: "before", doing_at: doing, due_date: "2026-10-30" }),
      ],
      { links: [dep("L1", "before", "after")] },
    );
    expect(ids(model, "doing")).toEqual(["before", "after"]);
  });

  it("lets a rank override the prerequisite rule", () => {
    const doing = "2026-10-13T08:00:00.000Z";
    const model = build(
      [task({ id: "after", doing_at: doing, rank: 1 }), task({ id: "before", doing_at: doing, rank: 2 })],
      { links: [dep("L1", "before", "after")] },
    );
    expect(ids(model, "doing")).toEqual(["after", "before"]);
  });

  it("keeps the order and does not hang when stored links form a circle", () => {
    const model = build([task({ id: "a", due_date: "2026-10-15" }), task({ id: "b", due_date: "2026-10-16" })], {
      links: [dep("L1", "a", "b"), dep("L2", "b", "a")],
    });
    expect(ids(model, "waiting")).toEqual(["a", "b"]);
  });

  it("shows the most recently ticked off task first in Done", () => {
    const model = build([
      task({ id: "old", status: "done", done_at: "2026-10-10T08:00:00.000Z", rank: 1 }),
      task({ id: "new", status: "done", done_at: "2026-10-13T08:00:00.000Z" }),
    ]);
    expect(ids(model, "done")).toEqual(["new", "old"]);
  });
});

describe("the Done window", () => {
  const edge = doneCutoff(NOW);
  const tasks = [
    task({ id: "inside", status: "done", done_at: edge }),
    task({ id: "outside", status: "done", done_at: "2026-10-07T09:59:59.999Z" }),
    task({ id: "recent", status: "done", done_at: "2026-10-14T09:00:00.000Z" }),
  ];

  it("shows the last seven days and counts the older ones", () => {
    expect(DONE_WINDOW_DAYS).toBe(7);
    expect(edge).toBe("2026-10-07T10:00:00.000Z");
    const model = build(tasks);
    expect(ids(model, "done")).toEqual(["recent", "inside"]);
    expect(model.rows[0]?.lanes.done.older).toBe(1);
    expect(model.olderDone).toBe(1);
    expect(model.counts.done).toBe(2);
  });

  it("shows the older ones too when asked", () => {
    const model = build(tasks, { showOlderDone: true });
    expect(ids(model, "done")).toEqual(["recent", "inside", "outside"]);
    expect(model.olderDone).toBe(0);
  });
});

describe("filters", () => {
  const tasks = [
    task({ id: "mine", assignee_id: ME.id }),
    task({ id: "theirs", assignee_id: OTHER.id }),
    task({ id: "nobody" }),
    task({ id: "p1", project_id: "P1" }),
  ];
  const projects = [project({ id: "P1", sort_order: 1 })];

  it("filters by person", () => {
    expect(ids(build(tasks, { person: "mine" }), "ready")).toEqual(["mine"]);
    expect(ids(build(tasks, { person: OTHER.id }), "ready")).toEqual(["theirs"]);
    expect(ids(build(tasks, { person: "everyone" }), "ready")).toHaveLength(4);
  });

  it("filters by project, including no project", () => {
    expect(ids(build(tasks, { project: "P1", projects }), "ready")).toEqual(["p1"]);
    expect(ids(build(tasks, { project: "none", projects }), "ready").sort()).toEqual(["mine", "nobody", "theirs"]);
  });

  it("works out waiting from every task, whatever the filter hides", () => {
    const model = build([task({ id: "P", assignee_id: OTHER.id }), task({ id: "A", assignee_id: ME.id })], {
      links: [dep("L1", "P", "A")],
      person: "mine",
    });
    expect(ids(model, "waiting")).toEqual(["A"]);
    expect(model.readyNow).toBe(0);
  });

  it("shows only the ready tasks for Ready now, and still counts them", () => {
    const model = build(
      [task({ id: "P" }), task({ id: "W" }), task({ id: "R" }), task({ id: "D", doing_at: "2026-10-13T08:00:00.000Z" })],
      { links: [dep("L1", "P", "W")], readyOnly: true },
    );
    expect(ids(model, "ready").sort()).toEqual(["P", "R"]);
    expect([ids(model, "waiting"), ids(model, "doing"), ids(model, "done")]).toEqual([[], [], []]);
    expect(model.counts).toEqual({ waiting: 0, ready: 2, doing: 0, done: 0 });
    expect(model.readyNow).toBe(2);
  });

  it("gives the stage of every live task, also those a filter hides", () => {
    const model = build([task({ id: "P", assignee_id: OTHER.id }), task({ id: "A", assignee_id: ME.id })], {
      links: [dep("L1", "P", "A")],
      person: "mine",
    });
    expect([...model.stages]).toEqual([["P", "ready"], ["A", "waiting"]]);
  });
});

describe("rows", () => {
  const projects = [
    project({ id: "B", name: "Beta", sort_order: 2 }),
    project({ id: "A", name: "Alpha", sort_order: 1 }),
    project({ id: "Z", name: "Archived", sort_order: 0, archived_at: "2026-10-01T00:00:00.000Z" }),
    project({ id: "E", name: "Empty", sort_order: 3 }),
  ];
  const tasks = [
    task({ id: "b1", project_id: "B" }),
    task({ id: "a1", project_id: "A" }),
    task({ id: "a2", project_id: "A", status: "done", done_at: "2026-10-13T08:00:00.000Z" }),
    task({ id: "z1", project_id: "Z" }),
    task({ id: "n1" }),
  ];

  it("makes one row per project in sort order, archived after active, then No project", () => {
    const model = build(tasks, { grouped: true, projects });
    expect(model.rows.map((r) => r.key)).toEqual(["A", "B", "Z", "none"]);
    expect(model.rows[0]?.project?.name).toBe("Alpha");
    expect(model.rows[3]?.project).toBeNull();
    expect(ids(model, "ready", 0)).toEqual(["a1"]);
    expect(model.counts.ready).toBe(4);
  });

  it("says how many of a project's tasks are done", () => {
    const row = build(tasks, { grouped: true, projects }).rows[0];
    expect(row?.done).toBe(1);
    expect(row?.total).toBe(2);
  });

  it("gives one row when grouping is off", () => {
    const model = build(tasks, { grouped: false, projects });
    expect(model.rows).toHaveLength(1);
    expect(model.rows[0]?.key).toBe("all");
    expect(model.rows[0]?.project).toBeNull();
    expect(ids(model, "ready")).toHaveLength(4);
  });

  it("gives no rows for an empty board", () => {
    expect(build([], { grouped: true, projects }).rows).toEqual([]);
    expect(build([], { grouped: false }).rows[0]?.lanes.ready.tasks).toEqual([]);
  });

  it("files a task of an unknown project under No project", () => {
    const model = build([task({ id: "x", project_id: "gone" })], { grouped: true, projects });
    expect(model.rows.map((r) => r.key)).toEqual(["none"]);
  });
});

describe("planMove", () => {
  const list = (...ranks: (number | null)[]) => ranks.map((rank, i) => ({ id: `t${i}`, rank }));

  it("does nothing at the edges or for an unknown task", () => {
    expect(planMove(list(1, 2), "t0", "up")).toEqual([]);
    expect(planMove(list(1, 2), "t0", "top")).toEqual([]);
    expect(planMove(list(1, 2), "t1", "down")).toEqual([]);
    expect(planMove(list(1, 2), "nope", "up")).toEqual([]);
    expect(planMove(list(), "t0", "up")).toEqual([]);
  });

  it("puts a ranked task between its new neighbours with one change", () => {
    expect(planMove(list(1, 2, 3), "t2", "up")).toEqual([{ id: "t2", rank: 1.5, previous: 3 }]);
    expect(planMove(list(1, 2, 3), "t0", "down")).toEqual([{ id: "t0", rank: 2.5, previous: 1 }]);
  });

  it("moves to the top a step before the first rank", () => {
    expect(planMove(list(1, 2, 3), "t2", "top")).toEqual([{ id: "t2", rank: 1 - RANK_STEP, previous: 3 }]);
  });

  it("ranks the unranked tasks above the new place first, in order, and the moved task last", () => {
    // [u0, u1, u2]: move u2 up. u0 gets a rank, then u2, and u1 stays unranked behind them.
    expect(planMove(list(null, null, null), "t2", "up")).toEqual([
      { id: "t0", rank: RANK_STEP, previous: null },
      { id: "t2", rank: 2 * RANK_STEP, previous: null },
    ]);
  });

  it("ranks the unranked task it moves past when moving down", () => {
    // [r1, u1, u2]: move r1 down. u1 is ranked first, then r1 goes after it.
    expect(planMove(list(1, null, null), "t0", "down")).toEqual([
      { id: "t1", rank: RANK_STEP, previous: null },
      { id: "t0", rank: 2 * RANK_STEP, previous: 1 },
    ]);
  });

  it("gives an unranked task at the top a rank before the first one", () => {
    expect(planMove(list(5, null), "t1", "up")).toEqual([{ id: "t1", rank: 5 - RANK_STEP, previous: null }]);
  });

  it("renumbers the order when two ranks are too close to split", () => {
    const changes = planMove(list(1, 1 + 1e-9, 3), "t2", "up");
    expect(changes).toEqual([
      { id: "t0", rank: RANK_STEP, previous: 1 },
      { id: "t2", rank: 2 * RANK_STEP, previous: 3 },
      { id: "t1", rank: 3 * RANK_STEP, previous: 1 + 1e-9 },
    ]);
  });
});

describe("parsePerson", () => {
  const users = new Map([
    [ME.id, ME],
    [OTHER.id, OTHER],
  ]);

  it("reads mine, another person, or falls back to everyone", () => {
    expect(parsePerson("mine", users, ME.id)).toBe("mine");
    expect(parsePerson(ME.id, users, ME.id)).toBe("mine");
    expect(parsePerson(OTHER.id, users, ME.id)).toBe(OTHER.id);
    expect(parsePerson("someone-else", users, ME.id)).toBe("everyone");
    expect(parsePerson(null, users, ME.id)).toBe("everyone");
  });
});

describe("linkedTaskCounts", () => {
  it("counts the live tasks linked to each note", () => {
    const tasks = new Map([
      ["T1", task({ id: "T1" })],
      ["T2", task({ id: "T2" })],
      ["T3", task({ id: "T3", archived_at: "2026-10-01T00:00:00.000Z" })],
    ]);
    const links = [
      link({ id: "L1", a_type: "note", a_id: "N1", b_type: "task", b_id: "T1" }),
      link({ id: "L2", a_type: "note", a_id: "N1", b_type: "task", b_id: "T2" }),
      link({ id: "L3", a_type: "note", a_id: "N1", b_type: "task", b_id: "T3" }),
      link({ id: "L4", a_type: "task", a_id: "T1", b_type: "note", b_id: "N2" }),
      link({ id: "L5", a_type: "task", a_id: "T1", b_type: "task", b_id: "T2", direction: "a_to_b" }),
    ];
    expect(linkedTaskCounts(links, tasks)).toEqual(new Map([["N1", 2], ["N2", 1]]));
  });
});