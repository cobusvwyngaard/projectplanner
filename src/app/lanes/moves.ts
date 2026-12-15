// What the card menu does: each change goes through the actions (so the server
// warnings show as they do for ticking off) and is followed by an Undo toast
// that sends the opposite change.

import type { TaskView } from "../../shared/types";
import { setDoing, setRank, setTaskDone } from "../actions";
import { taskTitle } from "../lib/items";
import type { DropPlan } from "../lib/dragMath";
import { planMove, type MoveKind, type RankChange } from "../lib/lanes";
import { showToast } from "../toast";

const quoted = (task: Pick<TaskView, "title">) => `“${taskTitle(task)}”`;

function undoable(message: string, undo: () => Promise<unknown>): void {
  showToast(message, "info", { label: "Undo", run: () => void undo() });
}

export async function startTask(task: TaskView): Promise<void> {
  if (await setDoing(task.id, true)) undoable(`Started ${quoted(task)}.`, () => setDoing(task.id, false));
}

export async function stopTask(task: TaskView): Promise<void> {
  if (await setDoing(task.id, false)) undoable(`Took ${quoted(task)} out of Doing.`, () => setDoing(task.id, true));
}

export async function finishTask(task: TaskView): Promise<void> {
  const wasDoing = task.doing_at !== null;
  if (!(await setTaskDone(task.id, true))) return;
  undoable(`Ticked off ${quoted(task)}.`, async () => {
    await setTaskDone(task.id, false);
    if (wasDoing) await setDoing(task.id, true);
  });
}

export async function reopenTask(task: TaskView): Promise<void> {
  if (await setTaskDone(task.id, false)) undoable(`Reopened ${quoted(task)}.`, () => setTaskDone(task.id, true));
}

const MOVED: Record<MoveKind, string> = { up: "up", down: "down", top: "to the top" };

/** Save the ranks one at a time, in order; false when one failed (the rest are left alone). */
async function saveRanks(changes: readonly RankChange[], pick: (change: RankChange) => number | null): Promise<boolean> {
  for (const change of changes) if (!(await setRank(change.id, pick(change)))) return false;
  return true;
}

/**
 * A card dropped in a lane: the stage change (if any) and then the ranks, each
 * through its own action so the server's warnings show, then one Undo toast. When
 * the ranks cannot be saved the stage change is taken back, so the card returns.
 */
export async function dropTask(task: TaskView, plan: DropPlan): Promise<void> {
  const { rule, ranks } = plan;
  if (rule.kind === "finish") return finishTask(task);
  if (rule.kind === "refuse") return;
  const doing = rule.kind === "start" ? true : rule.kind === "stop" ? false : null;
  if (doing !== null && !(await setDoing(task.id, doing))) return;
  if (!(await saveRanks(ranks, (c) => c.rank))) {
    if (doing !== null) await setDoing(task.id, !doing);
    return;
  }
  const where = doing === null ? "" : doing ? " to Doing" : " to Ready";
  undoable(`Moved ${quoted(task)}${where}.`, async () => {
    await saveRanks([...ranks].reverse(), (c) => c.previous);
    if (doing !== null) await setDoing(task.id, !doing);
  });
}

/** Move a task up, down or to the top of the tasks shown with it (its lane and row). */
export async function moveTask(order: readonly TaskView[], task: TaskView, how: MoveKind): Promise<void> {
  const changes = planMove(order, task.id, how);
  if (changes.length === 0 || !(await saveRanks(changes, (c) => c.rank))) return;
  undoable(`Moved ${quoted(task)} ${MOVED[how]}.`, () => saveRanks([...changes].reverse(), (c) => c.previous));
}
