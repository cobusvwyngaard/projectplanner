// The chain of a selected task on the Lanes board (docs/board-redesign.md
// sections 2.5 and 2.7): the steps in order (what it waits for, all the way
// back, the task, and what waits for it, all the way forward), how many of them
// sit in each lane, and the step before and after. The layering is the
// Sequence view's, so both views number a chain the same way. Pure.

import type { TaskStage } from "../../shared/stage";
import type { Id, Link, TaskView } from "../../shared/types";
import { compareTasks, selectionChain, sequenceGroup, type SequenceGroup, type TaskEdge } from "./sequence";

export type ChainRole = "upstream" | "selected" | "downstream";

export interface ChainStep {
  task: TaskView;
  /** From 1, in the order of the whole chain */
  number: number;
  role: ChainRole;
  stage: TaskStage;
}

export interface LaneChain {
  selected: Id;
  /** In order, the selected task among them */
  steps: ChainStep[];
  numbers: ReadonlyMap<Id, number>;
  /** The dependencies between two tasks of the chain, for the arrows */
  edges: TaskEdge[];
}

/** Every live task and the dependencies between them, ready for chains. */
export function chainGroup(tasks: ReadonlyMap<Id, TaskView>, links: Iterable<Link>): SequenceGroup {
  return sequenceGroup([...tasks.values()].filter((t) => t.archived_at === null), links);
}

/** The chain through a task, or null when the task has no dependency (or is not live). */
export function laneChain(group: SequenceGroup, selected: Id, stages: ReadonlyMap<Id, TaskStage>): LaneChain | null {
  const chain = selectionChain(group, selected);
  if (!chain) return null;
  const steps = [...chain.numbers].flatMap(([id, number]): ChainStep[] => {
    const task = group.tasks.get(id);
    const stage = stages.get(id);
    if (!task || stage === undefined) return [];
    return [{ task, number, role: id === selected ? "selected" : chain.upstream.has(id) ? "upstream" : "downstream", stage }];
  });
  steps.sort((a, b) => a.number - b.number);
  const edges = group.taskEdges.filter((e) => chain.numbers.has(e.before) && chain.numbers.has(e.after));
  return { selected, steps, numbers: chain.numbers, edges };
}

/** How many chain steps sit in each lane; only steps in `shown` (the tasks the lanes draw) count. */
export function chainLaneCounts(chain: LaneChain, shown: ReadonlySet<Id>): Record<TaskStage, number> {
  const counts: Record<TaskStage, number> = { waiting: 0, ready: 0, doing: 0, done: 0 };
  for (const step of chain.steps) if (shown.has(step.task.id)) counts[step.stage] += 1;
  return counts;
}

export type ChainWay = "previous" | "next";

/**
 * The task a step away: Previous is a direct prerequisite, Next a direct
 * dependant. When there are several, the first by rank, then due date; null at
 * either end of the chain.
 */
export function stepFrom(group: SequenceGroup, from: Id, way: ChainWay): Id | null {
  const candidates = group.taskEdges
    .filter((e) => (way === "previous" ? e.after === from : e.before === from))
    .flatMap((e) => group.tasks.get(way === "previous" ? e.before : e.after) ?? []);
  candidates.sort(compareTasks);
  return candidates[0]?.id ?? null;
}
