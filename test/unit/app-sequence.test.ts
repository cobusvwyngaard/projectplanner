import { describe, expect, it } from "vitest";
import { MIN_CHAIN, selectionChain, sequenceGroup, sequenceModel, type SequenceGroup } from "../../src/app/lib/sequence";
import type { Link, TaskView } from "../../src/shared/types";
import { ME, OTHER, link, project, task } from "./app-fixtures";

/** `before` must be done first, then `after`. */
function dep(before: string, after: string): Link {
  return link({ id: `L-${before}-${after}`, a_type: "task", a_id: before, b_type: "task", b_id: after, direction: "a_to_b" });
}

const tasksOf = (...ids: string[]): TaskView[] => ids.map((id) => task({ id }));
const stepIds = (g: SequenceGroup) => g.steps.map((s) => s.nodes.map((n) => n.id));

describe("steps", () => {
  it("numbers a linear chain of three one step each", () => {
    const g = sequenceGroup(tasksOf("A", "B", "C"), [dep("A", "B"), dep("B", "C")]);
    expect(stepIds(g)).toEqual([["A"], ["B"], ["C"]]);
    expect(g.steps.map((s) => s.number)).toEqual([1, 2, 3]);
    expect(g.edges.map((e) => [e.from, e.to, e.long])).toEqual([["A", "B", false], ["B", "C", false]]);
    expect(g.independent).toEqual([]);
  });

  it("puts the join of a diamond one step past its latest prerequisite", () => {
    const g = sequenceGroup(tasksOf("A", "B", "C", "D"), [dep("A", "B"), dep("A", "C"), dep("B", "D"), dep("C", "D")]);
    expect(stepIds(g)).toEqual([["A"], ["B", "C"], ["D"]]);
  });

  it("starts every task with nothing in front of it at step 1", () => {
    const g = sequenceGroup(tasksOf("A", "B", "C", "D"), [dep("A", "C"), dep("B", "D")]);
    expect(stepIds(g)).toEqual([["A", "B"], ["C", "D"]]);
  });

  it("uses the longest path and flags the edge that skips a step as long", () => {
    const g = sequenceGroup(tasksOf("A", "B", "C"), [dep("A", "B"), dep("B", "C"), dep("A", "C")]);
    expect(stepIds(g)).toEqual([["A"], ["B"], ["C"]]);
    const long = g.edges.filter((e) => e.long);
    expect(long.map((e) => [e.from, e.to, e.fromStep, e.toStep])).toEqual([["A", "C", 1, 3]]);
  });

  it("orders the tasks of a step by rank, then due date, then creation time", () => {
    const g = sequenceGroup(
      [
        task({ id: "R" }),
        task({ id: "X", rank: 20 }),
        task({ id: "Y", rank: 10 }),
        task({ id: "L", due_date: "2026-11-02" }),
        task({ id: "E", due_date: "2026-11-01" }),
        task({ id: "N1", created_at: "2026-10-14T07:00:00.000Z" }),
        task({ id: "N0", created_at: "2026-10-14T06:30:00.000Z" }),
        task({ id: "P" }),
      ],
      ["R", "X", "Y", "L", "E", "N1", "N0"].map((id) => dep("P", id)),
    );
    expect(stepIds(g)[1]).toEqual(["Y", "X", "E", "L", "R", "N0", "N1"]);
  });
});

describe("independent tasks", () => {
  it("lists open tasks with no dependency either way, and leaves them out of the steps", () => {
    const g = sequenceGroup(tasksOf("A", "B", "S"), [dep("A", "B")]);
    expect(g.independent.map((t) => t.id)).toEqual(["S"]);
    expect(stepIds(g)).toEqual([["A"], ["B"]]);
  });

  it("does not count plain connections or notes as dependencies", () => {
    const related = link({ id: "L1", a_type: "task", a_id: "A", b_type: "task", b_id: "B", direction: "none" });
    const toNote = link({ id: "L2", a_type: "note", a_id: "N1", b_type: "task", b_id: "A", direction: "none" });
    const g = sequenceGroup(tasksOf("A", "B"), [related, toNote]);
    expect(g.independent.map((t) => t.id)).toEqual(["A", "B"]);
    expect(g.steps).toEqual([]);
  });

  it("leaves a done task with no links out altogether", () => {
    const g = sequenceGroup([task({ id: "A", status: "done", done_at: "2026-10-13T08:00:00.000Z" })], []);
    expect(g.independent).toEqual([]);
    expect(g.steps).toEqual([]);
  });

  it("makes a task independent when its only link goes to an archived task", () => {
    const gone = task({ id: "G", archived_at: "2026-10-01T00:00:00.000Z" });
    const g = sequenceGroup([task({ id: "A" }), gone], [dep("G", "A")]);
    expect(g.independent.map((t) => t.id)).toEqual(["A"]);
    expect(g.steps).toEqual([]);
  });
});

describe("done and archived", () => {
  it("keeps a done prerequisite as an earlier step", () => {
    const done = task({ id: "A", status: "done", done_at: "2026-10-13T08:00:00.000Z" });
    const g = sequenceGroup([done, task({ id: "B" })], [dep("A", "B")]);
    expect(stepIds(g)).toEqual([["A"], ["B"]]);
    expect(g.steps[0]?.nodes[0]?.tasks[0]?.status).toBe("done");
  });

  it("ignores archived tasks and the links that touch them", () => {
    const gone = task({ id: "B", archived_at: "2026-10-01T00:00:00.000Z" });
    const g = sequenceGroup([task({ id: "A" }), gone, task({ id: "C" })], [dep("A", "B"), dep("B", "C")]);
    expect(g.steps).toEqual([]);
    expect(g.independent.map((t) => t.id)).toEqual(["A", "C"]);
  });

  it("ignores archived links", () => {
    const g = sequenceGroup(tasksOf("A", "B"), [{ ...dep("A", "B"), archived_at: "2026-10-01T00:00:00.000Z" }]);
    expect(g.independent.map((t) => t.id)).toEqual(["A", "B"]);
  });
});

describe("circles", () => {
  it("does not hang on a circle, and draws no backwards arrow", () => {
    const g = sequenceGroup(tasksOf("A", "B", "C", "D"), [dep("A", "B"), dep("B", "C"), dep("C", "B"), dep("C", "D")]);
    const placed = g.steps.flatMap((s) => s.nodes.map((n) => n.id)).sort();
    expect(placed).toEqual(["A", "B", "C", "D"]);
    for (const e of g.edges) expect(e.toStep).toBeGreaterThan(e.fromStep);
    expect(selectionChain(g, "B")).not.toBeNull();
  });

  it("copes with a task that waits for itself, and a circle of everything", () => {
    const g = sequenceGroup(tasksOf("A", "B"), [dep("A", "A"), dep("A", "B"), dep("B", "A")]);
    expect(g.steps.flatMap((s) => s.nodes)).toHaveLength(2);
    const chain = selectionChain(g, "A");
    expect(chain?.downstream.has("A")).toBe(false);
  });
});

describe("collapsing chains", () => {
  const ids = ["A", "B", "C", "D", "E", "F"];
  const line = ids.slice(1).map((id, i) => dep(ids[i] ?? "", id));

  it("folds a straight run of four or more into one chain node", () => {
    const g = sequenceGroup(tasksOf(...ids), line);
    expect(g.steps).toHaveLength(1);
    const node = g.steps[0]?.nodes[0];
    expect(node?.kind).toBe("chain");
    expect(node?.id).toBe("chain:A");
    expect(node?.tasks.map((t) => t.id)).toEqual(ids);
    expect(g.edges).toEqual([]);
  });

  it("opens the chain when it is expanded", () => {
    const g = sequenceGroup(tasksOf(...ids), line, new Set(["chain:A"]));
    expect(g.steps).toHaveLength(6);
    expect(g.steps.every((s) => s.nodes[0]?.kind === "task")).toBe(true);
  });

  it("does not fold fewer than the minimum", () => {
    expect(MIN_CHAIN).toBe(4);
    const g = sequenceGroup(tasksOf("A", "B", "C"), [dep("A", "B"), dep("B", "C")]);
    expect(g.steps.every((s) => s.nodes[0]?.kind === "task")).toBe(true);
  });

  it("keeps the arrows into and out of a folded run, and stops the run where the line branches", () => {
    // S -> A -> B -> C -> D -> T, but D also feeds U, so the run is S..D (S has no other successor).
    const all = ["S", "A", "B", "C", "D", "T", "U"];
    const g = sequenceGroup(tasksOf(...all), [dep("S", "A"), dep("A", "B"), dep("B", "C"), dep("C", "D"), dep("D", "T"), dep("D", "U")]);
    const chain = g.steps.flatMap((s) => s.nodes).find((n) => n.kind === "chain");
    expect(chain?.tasks.map((t) => t.id)).toEqual(["S", "A", "B", "C", "D"]);
    expect(g.edges.map((e) => [e.from, e.to]).sort()).toEqual([["chain:S", "T"], ["chain:S", "U"]]);
  });

  it("does not fold a diamond", () => {
    const g = sequenceGroup(tasksOf("A", "B", "C", "D"), [dep("A", "B"), dep("A", "C"), dep("B", "D"), dep("C", "D")]);
    expect(g.steps.flatMap((s) => s.nodes).every((n) => n.kind === "task")).toBe(true);
  });
});

describe("the chain of a task", () => {
  const g = sequenceGroup(tasksOf("A", "B", "C", "D", "X", "Y"), [dep("A", "B"), dep("B", "C"), dep("B", "D"), dep("X", "Y")]);

  it("finds what is upstream and downstream, all the way", () => {
    const chain = selectionChain(g, "B");
    expect([...(chain?.upstream ?? [])]).toEqual(["A"]);
    expect([...(chain?.downstream ?? [])].sort()).toEqual(["C", "D"]);
    expect([...(chain?.numbers ?? [])].sort()).toEqual([["A", 1], ["B", 2], ["C", 3], ["D", 4]]);
  });

  it("is empty at the ends and null for a task with no dependency", () => {
    expect(selectionChain(g, "A")?.upstream.size).toBe(0);
    expect(selectionChain(g, "D")?.downstream.size).toBe(0);
    expect(selectionChain(g, "Z")).toBeNull();
  });
});

describe("one sequence per project", () => {
  const p1 = project({ id: "P1", sort_order: 1 });
  const p2 = project({ id: "P2", sort_order: 2 });
  const tasks = new Map(
    [
      task({ id: "A", project_id: "P1", assignee_id: ME.id }),
      task({ id: "B", project_id: "P1", assignee_id: OTHER.id }),
      task({ id: "C", project_id: "P2" }),
      task({ id: "D" }),
      task({ id: "E", status: "done", done_at: "2026-10-13T08:00:00.000Z", project_id: "P2" }),
    ].map((t) => [t.id, t]),
  );
  const base = { tasks, links: [dep("A", "B")], projects: new Map([p1, p2].map((p) => [p.id, p])), me: ME.id, person: "everyone" as const, project: "all" as const, expanded: new Set<string>() };

  it("lists each project that has something to show, and No project last", () => {
    const model = sequenceModel(base);
    expect(model.map((m) => m.key)).toEqual(["P1", "P2", "none"]);
    expect(model[0]?.done).toBe(0);
    expect(model[1]).toMatchObject({ done: 1, total: 2 });
    expect(stepIds(model[0]?.group ?? sequenceGroup([], []))).toEqual([["A"], ["B"]]);
  });

  it("ignores a link between two projects", () => {
    const model = sequenceModel({ ...base, links: [dep("A", "C")] });
    expect(model.find((m) => m.key === "P1")?.group.independent.map((t) => t.id)).toEqual(["A", "B"]);
    expect(model.find((m) => m.key === "P2")?.group.independent.map((t) => t.id)).toEqual(["C"]);
  });

  it("filters by project and by person", () => {
    expect(sequenceModel({ ...base, project: "P2" }).map((m) => m.key)).toEqual(["P2"]);
    expect(sequenceModel({ ...base, project: "none" }).map((m) => m.key)).toEqual(["none"]);
    const mine = sequenceModel({ ...base, person: "mine" });
    expect(mine.map((m) => m.key)).toEqual(["P1"]);
    expect(mine[0]?.group.independent.map((t) => t.id)).toEqual(["A"]);
    expect(sequenceModel({ ...base, person: OTHER.id }).flatMap((m) => m.group.independent.map((t) => t.id))).toEqual(["B"]);
  });
});

describe("size", () => {
  it("lays out 80 tasks in a few steps quickly", () => {
    const many = Array.from({ length: 80 }, (_, i) => task({ id: `T${String(i).padStart(2, "0")}` }));
    const links: Link[] = [];
    for (let i = 1; i < 80; i++) {
      links.push(dep(`T${String(Math.floor((i - 1) / 2)).padStart(2, "0")}`, `T${String(i).padStart(2, "0")}`));
      if (i > 3) links.push(dep(`T${String(i - 3).padStart(2, "0")}`, `T${String(i).padStart(2, "0")}`));
    }
    const started = performance.now();
    const g = sequenceGroup(many, links);
    const chain = selectionChain(g, "T40");
    const elapsed = performance.now() - started;
    expect(g.steps.flatMap((s) => s.nodes)).toHaveLength(80);
    expect(chain?.numbers.size).toBeGreaterThan(1);
    expect(elapsed).toBeLessThan(500);
  });
});
