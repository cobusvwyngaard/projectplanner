// What the card menu does: each change goes through the actions (so the server
// warnings show as they do for ticking off) and is followed by an Undo toast
// that sends the opposite change.

import type { TaskView } from "../../shared/types";
import { setDoing, setRank, setTaskDone } from "../actions";
import { taskTitle } from "../lib/items";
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

/** Move a task up, down or to the top of the tasks shown with it (its lane and row). */
export async function moveTask(order: readonly TaskView[], task: TaskView, how: MoveKind): Promise<void> {
  const changes = planMove(order, task.id, how);
  if (changes.length === 0 || !(await saveRanks(changes, (c) => c.rank))) return;
  undoable(`Moved ${quoted(task)} ${MOVED[how]}.`, () => saveRanks([...changes].reverse(), (c) => c.previous));
}
