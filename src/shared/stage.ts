// Where a task sits on the Lanes board, and the order of tasks inside a lane.
// Pure functions shared by the Worker and the app, so they cannot disagree
// (docs/board-redesign.md sections 2.2 and 3).

import type { Task, Timestamp } from "./types";

export type TaskStage = "waiting" | "ready" | "doing" | "done";

/**
 * The stage of a task. Done wins; then a task a person has started is Doing,
 * even when it still waits for something (waiting is advisory, never a lock);
 * then a task with at least one open, non-archived prerequisite is Waiting;
 * anything else is Ready. `openPrerequisiteCount` counts prerequisites that are
 * neither done nor archived.
 */
export function taskStage(task: Pick<Task, "status"> & { doing_at: Timestamp | null }, openPrerequisiteCount: number): TaskStage {
  if (task.status === "done") return "done";
  if (task.doing_at !== null) return "doing";
  return openPrerequisiteCount > 0 ? "waiting" : "ready";
}

/** How many of a task's prerequisites are still open: not done and not archived. */
export function countOpenPrerequisites(prerequisites: readonly Pick<Task, "status" | "archived_at">[]): number {
  return prerequisites.filter((p) => p.status !== "done" && p.archived_at === null).length;
}

/** Gap left between ranks when a task is placed at either end of a lane. */
export const RANK_STEP = 1024;

/** Two neighbouring ranks closer than this need the lane to be renumbered. */
export const RANK_MIN_GAP = 1e-6;

/**
 * The rank for a task dropped between two neighbours: the midpoint, a step
 * past the only neighbour at either end, or the first step in an empty lane.
 */
export function rankBetween(before: number | null, after: number | null): number {
  if (before !== null && after !== null) return (before + after) / 2;
  if (before !== null) return before + RANK_STEP;
  if (after !== null) return after - RANK_STEP;
  return RANK_STEP;
}

/** True when two neighbours in a sorted list of ranks are closer than RANK_MIN_GAP. */
export function needsRenormalise(ranks: readonly number[]): boolean {
  for (let i = 1; i < ranks.length; i++) {
    const previous = ranks[i - 1];
    const current = ranks[i];
    if (previous !== undefined && current !== undefined && Math.abs(current - previous) < RANK_MIN_GAP) return true;
  }
  return false;
}
