import { describe, expect, it } from "vitest";
import type { TaskStage } from "../../src/shared/stage";
import { chainGroup, chainLaneCounts, laneChain, stepFrom } from "../../src/app/lib/chain";
import { lanesModel } from "../../src/app/lib/lanes";
import type { Link, TaskView } from "../../src/shared/types";
import { ME, link, task } from "./app-fixtures";

/** `before` must be done first, then `after`. */
function dep(before: string, after: string): Link {
  return link({ id: `${before}-${after}`, a_type: "task", a_id: before, b_type: "task", b_id: after, direction: "a_to_b" });
}

function make(ids: string[], over: Record<string, Partial<TaskView>> = {}): Map<string, TaskView> {
  return new Map(ids.map((id) => [id, task({ id, ...over[id] })]));
}

function stagesOf(tasks: Map<string, TaskView>, links: Link[]): ReadonlyMap<string, TaskStage> {
  return lanesModel({
    tasks,
    links,
    notes: new Map(),
    projects: new Map(),
    me: ME.id,
    person: "everyone",
    project: "all",
    grouped: true,
    now: new Date("2026-10-14T06:00:00.000Z"),
    showOlderDone: false,
  }).stages;
}

const idsOf = (chain: NonNullable<ReturnType<typeof laneChain>>) => chain.steps.map((s) => s.task.id);

describe("laneChain", () => {
  const tasks = make(["A", "B", "C", "D"], { A: { status: "done", done_at: "2026-10-13T08:00:00.000Z" }, C: { doing_at: "2026-10-14T05:00:00.000Z" } });
  const links = [dep("A", "B"), dep("B", "C"), dep("C", "D")];
  const group = chainGroup(tasks, links);
  const stages = stagesOf(tasks, links);

  it("orders upstream steps, the task and downstream steps, numbered from 1", () => {
    const chain = laneChain(group, "B", stages);
    expect(chain && idsOf(chain)).toEqual(["A", "B", "C", "D"]);
    expect(chain?.steps.map((s) => [s.number, s.role, s.stage])).toEqual([
      [1, "upstream", "done"],
      [2, "selected", "ready"],
      [3, "downstream", "doing"],
      [4, "downstream", "waiting"],
    ]);
    expect(chain?.numbers.get("C")).toBe(3);
  });

  it("gives every member the same numbers whichever member is selected", () => {
    const fromEnd = laneChain(group, "D", stages);
    expect(fromEnd?.steps.map((s) => s.number)).toEqual([1, 2, 3, 4]);
    expect(fromEnd?.steps.map((s) => s.role)).toEqual(["upstream", "upstream", "upstream", "selected"]);
  });

  it("lists the dependencies between members for the arrows", () => {
    const chain = laneChain(group, "B", stages);
    expect(chain?.edges.map((e) => `${e.before}>${e.after}`)).toEqual(["A>B", "B>C", "C>D"]);
  });

  it("layers a diamond by the longest path", () => {
    const diamond = make(["A", "B", "C", "D", "E"]);
    const edges = [dep("A", "B"), dep("A", "C"), dep("B", "D"), dep("C", "D"), dep("A", "D"), dep("X", "Y")];
    const chain = laneChain(chainGroup(diamond, edges), "B", stagesOf(diamond, edges));
    expect(chain && idsOf(chain)).toEqual(["A", "B", "D"]);
    expect(chain?.steps.map((s) => s.number)).toEqual([1, 2, 3]);
  });

  it("has no chain for a task with no dependency", () => {
    const alone = make(["A", "B", "Z"]);
    const edges = [dep("A", "B")];
    expect(laneChain(chainGroup(alone, edges), "Z", stagesOf(alone, edges))).toBeNull();
    expect(laneChain(group, "nobody", stages)).toBeNull();
  });

  it("leaves archived tasks out", () => {
    const some = make(["A", "B", "C"], { B: { archived_at: "2026-10-14T05:00:00.000Z" } });
    const edges = [dep("A", "B"), dep("B", "C")];
    expect(laneChain(chainGroup(some, edges), "A", stagesOf(some, edges))).toBeNull();
  });
});

describe("chainLaneCounts", () => {
  const tasks = make(["A", "B", "C", "D"], { A: { status: "done", done_at: "2026-10-13T08:00:00.000Z" }, C: { doing_at: "2026-10-14T05:00:00.000Z" } });
  const links = [dep("A", "B"), dep("B", "C"), dep("C", "D")];
  const chain = laneChain(chainGroup(tasks, links), "B", stagesOf(tasks, links));

  it("counts the steps in each lane", () => {
    expect(chain && chainLaneCounts(chain, new Set(["A", "B", "C", "D"]))).toEqual({ waiting: 1, ready: 1, doing: 1, done: 1 });
  });

  it("counts only the steps the lanes show", () => {
    expect(chain && chainLaneCounts(chain, new Set(["B", "D"]))).toEqual({ waiting: 1, ready: 1, doing: 0, done: 0 });
  });
});

describe("stepFrom", () => {
  it("goes to a direct prerequisite and a direct dependant, and stops at the ends", () => {
    const tasks = make(["A", "B", "C"]);
    const group = chainGroup(tasks, [dep("A", "B"), dep("B", "C")]);
    expect(stepFrom(group, "B", "previous")).toBe("A");
    expect(stepFrom(group, "B", "next")).toBe("C");
    expect(stepFrom(group, "A", "previous")).toBeNull();
    expect(stepFrom(group, "C", "next")).toBeNull();
    expect(stepFrom(group, "nobody", "next")).toBeNull();
  });

  it("picks among several by rank, then due date", () => {
    const tasks = make(["S", "R", "D1", "D2", "N"], { R: { rank: 5 }, D1: { due_date: "2026-11-01" }, D2: { due_date: "2026-10-20" } });
    const group = chainGroup(tasks, ["R", "D1", "D2", "N"].map((id) => dep("S", id)));
    expect(stepFrom(group, "S", "next")).toBe("R");
    const noRank = make(["S", "D1", "D2", "N"], { D1: { due_date: "2026-11-01" }, D2: { due_date: "2026-10-20" } });
    const byDue = chainGroup(noRank, ["D1", "D2", "N"].map((id) => dep("S", id)));
    expect(stepFrom(byDue, "S", "next")).toBe("D2");
    const before = chainGroup(noRank, ["D1", "D2", "N"].map((id) => dep(id, "S")));
    expect(stepFrom(before, "S", "previous")).toBe("D2");
  });
});
