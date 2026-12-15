import { describe, expect, it } from "vitest";
import { MIN_CHAIN, selectionChain, sequenceGroup, sequenceModel, type SequenceGroup } from "../../src/app/lib/sequence";
import type { Link, TaskView } from "../../src/shared/types";
import { ME, link, project, task } from "./app-fixtures";

/** `before` must be done first, then `after`. */
function dep(before: string, after: string): Link {
  return link({ id: `${before}-${after}`, a_type: "task", a_id: before, b_type: "task", b_id: after, direction: "a_to_b" });
}

function make(ids: string[], over: Record<string, Partial<TaskView>> = {}): TaskView[] {
  return ids.map((id) => task({ id, ...over[id] }));
}

const stepIds = (g: SequenceGroup) => g.steps.map((s) => s.nodes.map((n) => n.id));

describe("sequenceGroup: steps", () => {
  it("numbers a linear chain one step at a time", () => {
    const g = sequenceGroup(make(["A", "B", "C"]), [dep("A", "B"), dep("B", "C")]);
    expect(stepIds(g)).toEqual([["A"], ["B"], ["C"]]);
    expect(g.steps.map((s) => s.number)).toEqual([1, 2, 3]);
    expect(g.independent).toEqual([]);
    expect(g.edges.map((e) => [e.from, e.to, e.long])).toEqual([["A", "B", false], ["B", "C", false]]);
  });

  it("puts a task after its latest prerequisite in a diamond", () => {
    const g = sequenceGroup(make(["A", "B", "C", "D"]), [dep("A", "B"), dep("A", "C"), dep("B", "D"), dep("C", "D")]);
    expect(stepIds(g)).toEqual([["A"], ["B", "C"], ["D"]]);
  });

  it("starts every task with nothing in front of it at step 1", () => {
    const g = sequenceGroup(make(["A", "B", "C"]), [dep("A", "C"), dep("B", "C")]);
    expect(stepIds(g)).toEqual([["A", "B"], ["C"]]);
  });

  it("flags an edge that skips steps as long, and keeps the short ones", () => {
    const g = sequenceGroup(make(["A", "B", "C"]), [dep("A", "B"), dep("B", "C"), dep("A", "C")]);
    const long = g.edges.filter((e) => e.long).map((e) => [e.from, e.to, e.fromStep, e.toStep]);
    expect(long).toEqual([["A", "C", 1, 3]]);
    expect(g.edges).toHaveLength(3);
  });

  it("orders tasks inside a step by rank, then due date, then creation time", () => {
    const tasks = make(["A", "R", "D1", "D2", "N1", "N2"], {
      R: { rank: 5 },
      D1: { due_date: "2026-11-01" },
      D2: { due_date: "2026-10-20" },
      N1: { created_at: "2026-10-14T08:00:00.000Z" },
      N2: { created_at: "2026-10-14T07:00:00.000Z" },
    });
    const g = sequenceGroup(tasks, ["R", "D1", "D2", "N1", "N2"].map((id) => dep("A", id)));
    expect(stepIds(g)[1]).toEqual(["R", "D2", "D1", "N2", "N1"]);
  });

  it("lists open tasks without links as Independent, and leaves done ones out", () => {
    const g = sequenceGroup(make(["A", "B", "I", "X"], { X: { status: "done", done_at: "2026-10-13T08:00:00.000Z" } }), [dep("A", "B")]);
    expect(g.independent.map((t) => t.id)).toEqual(["I"]);
    expect(stepIds(g)).toEqual([["A"], ["B"]]);
  });

  it("ignores related links (no direction)", () => {
    const related = link({ id: "R1", a_type: "task", a_id: "A", b_type: "task", b_id: "B", direction: "none" });
    const g = sequenceGroup(make(["A", "B"]), [related]);
    expect(g.independent.map((t) => t.id)).toEqual(["A", "B"]);
    expect(g.steps).toEqual([]);
  });

  it("keeps a done prerequisite as an earlier step", () => {
    const g = sequenceGroup(make(["A", "B"], { A: { status: "done", done_at: "2026-10-13T08:00:00.000Z" } }), [dep("A", "B")]);
    expect(stepIds(g)).toEqual([["A"], ["B"]]);
    expect(g.steps[0]?.nodes[0]?.tasks[0]?.status).toBe("done");
  });

  it("ignores archived tasks and the links to them", () => {
    const g = sequenceGroup(make(["A", "B", "C"], { B: { archived_at: "2026-10-01T00:00:00.000Z" } }), [dep("A", "B"), dep("B", "C")]);
    expect(g.steps).toEqual([]);
    expect(g.independent.map((t) => t.id)).toEqual(["A", "C"]);
  });

  it("ignores archived links", () => {
    const gone = { ...dep("A", "B"), archived_at: "2026-10-01T00:00:00.000Z" };
    expect(sequenceGroup(make(["A", "B"]), [gone]).steps).toEqual([]);
  });

  it("does not hang on a circle and still places every task", () => {
    const g = sequenceGroup(make(["A", "B", "C", "S"]), [dep("A", "B"), dep("B", "C"), dep("C", "A"), dep("S", "A")]);
    const placed = g.steps.flatMap((s) => s.nodes.map((n) => n.id)).sort();
    expect(placed).toEqual(["A", "B", "C", "S"]);
    expect(g.edges.every((e) => e.toStep > e.fromStep)).toBe(true);
  });

  it("lays out 80 tasks quickly", () => {
    const ids = Array.from({ length: 80 }, (_, i) => `T${i}`);
    const links = ids.flatMap((id, i) => [i > 0 ? dep(`T${i - 1}`, id) : null, i > 2 ? dep(`T${i - 3}`, id) : null]).filter((l): l is Link => l !== null);
    const started = performance.now();
    const g = sequenceGroup(make(ids), links, new Set(["chain:T0"]));
    expect(g.steps).toHaveLength(80);
    expect(performance.now() - started).toBeLessThan(500);
  });
});

describe("sequenceGroup: chains", () => {
  it("folds a straight run of four or more into one chain node", () => {
    const ids = ["A", "B", "C", "D", "E"];
    const g = sequenceGroup(make(ids), [dep("A", "B"), dep("B", "C"), dep("C", "D"), dep("D", "E")]);
    expect(MIN_CHAIN).toBe(4);
    expect(stepIds(g)).toEqual([["chain:A"]]);
    expect(g.steps[0]?.nodes[0]?.kind).toBe("chain");
    expect(g.steps[0]?.nodes[0]?.tasks.map((t) => t.id)).toEqual(ids);
  });

  it("shows the tasks again when the chain is expanded", () => {
    const g = sequenceGroup(make(["A", "B", "C", "D"]), [dep("A", "B"), dep("B", "C"), dep("C", "D")], new Set(["chain:A"]));
    expect(stepIds(g)).toEqual([["A"], ["B"], ["C"], ["D"]]);
  });

  it("lists every straight run, folded or open", () => {
    const ids = ["A", "B", "C", "D"];
    const links = [dep("A", "B"), dep("B", "C"), dep("C", "D")];
    expect(sequenceGroup(make(ids), links).chains.map((c) => c.id)).toEqual(["chain:A"]);
    expect(sequenceGroup(make(ids), links, new Set(["chain:A"])).chains.map((c) => c.id)).toEqual(["chain:A"]);
  });

  it("leaves a run of three alone", () => {
    const g = sequenceGroup(make(["A", "B", "C"]), [dep("A", "B"), dep("B", "C")]);
    expect(g.steps.flatMap((s) => s.nodes).every((n) => n.kind === "task")).toBe(true);
  });

  it("does not fold across a branch, and shifts later steps up when it folds", () => {
    const tasks = make(["A", "B", "C", "D", "E", "F", "G"]);
    const straight = [dep("A", "B"), dep("B", "C"), dep("C", "D"), dep("D", "E")];
    const branched = sequenceGroup(tasks, [...straight, dep("B", "F")]);
    expect(stepIds(branched).flat().some((id) => id.startsWith("chain:"))).toBe(false);
    const folded = sequenceGroup(tasks, [...straight, dep("E", "F"), dep("G", "F")]);
    expect(stepIds(folded)).toEqual([["chain:A", "G"], ["F"]]);
    expect(folded.edges.map((e) => [e.from, e.to])).toEqual([["chain:A", "F"], ["G", "F"]]);
  });
});

describe("selectionChain", () => {
  const g = sequenceGroup(make(["A", "B", "C", "D", "X", "I"]), [dep("A", "B"), dep("B", "C"), dep("B", "D"), dep("X", "D")], new Set());

  it("returns everything before and after, all the way", () => {
    const chain = selectionChain(g, "B");
    expect([...(chain?.upstream ?? [])]).toEqual(["A"]);
    expect([...(chain?.downstream ?? [])].sort()).toEqual(["C", "D"]);
  });

  it("numbers the chain in step order, the task included", () => {
    const chain = selectionChain(g, "B");
    expect(chain?.numbers.get("A")).toBe(1);
    expect(chain?.numbers.get("B")).toBe(2);
    expect([chain?.numbers.get("C"), chain?.numbers.get("D")].sort()).toEqual([3, 4]);
    expect(chain?.numbers.has("X")).toBe(false);
  });

  it("is null for a task with no dependencies", () => {
    expect(selectionChain(g, "I")).toBeNull();
  });

  it("survives a circle", () => {
    const circle = sequenceGroup(make(["A", "B"]), [dep("A", "B"), dep("B", "A")]);
    const chain = selectionChain(circle, "A");
    expect([...(chain?.upstream ?? [])]).toEqual(["B"]);
  });
});

describe("sequenceModel", () => {
  const p1 = project({ id: "P1", name: "Wedding", sort_order: 1 });
  const p2 = project({ id: "P2", name: "Garden", sort_order: 2 });
  const tasks = [
    task({ id: "A", project_id: "P1", assignee_id: ME.id }),
    task({ id: "B", project_id: "P1" }),
    task({ id: "G", project_id: "P2" }),
    task({ id: "N" }),
  ];
  const input = {
    tasks: new Map(tasks.map((t) => [t.id, t])),
    links: [dep("A", "B")],
    projects: new Map([p1, p2].map((p) => [p.id, p])),
    me: ME.id,
    person: "everyone" as const,
    project: "all" as const,
    expanded: new Set<string>(),
  };

  it("makes one sequence per project with something to show, in project order, No project last", () => {
    expect(sequenceModel(input).map((p) => p.key)).toEqual(["P1", "P2", "none"]);
  });

  it("filters by project and by person", () => {
    expect(sequenceModel({ ...input, project: "P2" }).map((p) => p.key)).toEqual(["P2"]);
    const mine = sequenceModel({ ...input, person: "mine" });
    expect(mine.map((p) => p.key)).toEqual(["P1"]);
    expect(mine[0]?.group.steps.flatMap((s) => s.nodes.map((n) => n.id))).toEqual(["A"]);
  });

  it("counts done and all live tasks of the project", () => {
    const done = { ...input, tasks: new Map([...input.tasks, ["B", task({ id: "B", project_id: "P1", status: "done" })]]) };
    expect(sequenceModel(done)[0]).toMatchObject({ done: 1, total: 2 });
  });
});
