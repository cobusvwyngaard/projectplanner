// A task card in a lane: tick box, title, what it waits for and what needs it,
// due date, notes, who. Tapping it opens the item panel; the ⋯ menu moves it.
// Stable hooks for the drag: data-task-id on the card. Space picks a card up (see useCardDrag).

import { memo, type KeyboardEvent, type PointerEvent } from "react";
import type { TaskStage } from "../../shared/stage";
import type { TaskView } from "../../shared/types";
import { ArrowRightIcon, BackIcon, CheckIcon, DownIcon, EyeIcon, NoteIcon, PlayIcon, TopIcon, UndoIcon, UpIcon } from "../components/icons";
import { AssigneeChip, ClaudeMark, DueChip, FromOutsideNote, TaskProject, WaitingNote } from "../components/ui";
import { setTaskDone } from "../actions";
import { waitingForText } from "../lib/dependencies";
import { taskTitle } from "../lib/items";
import type { LaneTask } from "../lib/lanes";
import { openItem } from "../router";
import { usePlanner } from "../store";
import { CardMenu, type MenuAction } from "./CardMenu";
import { finishTask, moveTask, reopenTask, startTask, stopTask } from "./moves";

/** What starts a drag from a card: a press (finger, pen, mouse) or a key. */
export interface CardHandlers {
  onPointerDown: (e: PointerEvent<HTMLElement>, task: TaskView, stage: TaskStage, rowKey: string) => void;
  onKeyDown: (e: KeyboardEvent<HTMLElement>, task: TaskView, stage: TaskStage, rowKey: string) => void;
}

export const LaneCard = memo(function LaneCard({
  item,
  order,
  showProject,
  rowKey,
  drag,
  onPointerDown,
  onKeyDown,
}: CardHandlers & {
  item: LaneTask;
  /** The tasks shown with this one, in order: its lane and row */
  order: readonly TaskView[];
  showProject: boolean;
  /** The row (project) the card sits in; a card is only dropped in its own row */
  rowKey: string;
  /** Lifted by a pointer (hidden, a clone follows it) or by the keyboard (stays, keeps focus) */
  drag: "hidden" | "picked" | null;
}) {
  const { task, stage } = item;
  const links = usePlanner((s) => s.links);
  const tasks = usePlanner((s) => s.tasks);
  const done = stage === "done";
  const title = taskTitle(task);
  const waiting = done ? null : waitingForText({ type: "task", id: task.id }, links.values(), tasks);
  const at = order.findIndex((t) => t.id === task.id);

  const actions: MenuAction[] = [];
  if (stage === "ready" || stage === "waiting") actions.push({ id: "start", label: "Start", icon: <PlayIcon size={18} />, run: () => void startTask(task) });
  if (stage === "doing") actions.push({ id: "stop", label: "Back to Ready", icon: <BackIcon size={18} />, run: () => void stopTask(task) });
  if (done) actions.push({ id: "reopen", label: "Reopen", icon: <UndoIcon size={18} />, run: () => void reopenTask(task) });
  else actions.push({ id: "done", label: "Done", icon: <CheckIcon size={18} />, run: () => void finishTask(task) });
  if (!done && at > 0) {
    actions.push({ id: "up", label: "Move up", icon: <UpIcon size={18} />, run: () => void moveTask(order, task, "up") });
  }
  if (!done && at >= 0 && at < order.length - 1) {
    actions.push({ id: "down", label: "Move down", icon: <DownIcon size={18} />, run: () => void moveTask(order, task, "down") });
  }
  if (!done && at > 0) {
    actions.push({ id: "top", label: "Move to top", icon: <TopIcon size={18} />, run: () => void moveTask(order, task, "top") });
  }
  actions.push({ id: "open", label: "Open", icon: <EyeIcon size={18} />, run: () => openItem({ type: "task", id: task.id }) });

  return (
    <li
      className={`lane-card lane-card--${stage}${waiting ? " lane-card--waiting" : ""}${drag ? ` lane-card--${drag}` : ""}`}
      data-task-id={task.id}
      data-stage={stage}
      tabIndex={done ? undefined : 0}
      {...(!done && { onPointerDown: (e: PointerEvent<HTMLElement>) => onPointerDown(e, task, stage, rowKey), onKeyDown: (e: KeyboardEvent<HTMLElement>) => onKeyDown(e, task, stage, rowKey) })}
    >
      <label className="task-check lane-check" title={done ? "Reopen" : "Tick off"}>
        <input
          type="checkbox"
          checked={done}
          aria-label={done ? `Reopen “${title}”` : `Tick off “${title}”`}
          onChange={(e) => void setTaskDone(task.id, e.target.checked)}
        />
        <CheckIcon size={14} className="task-check-tick" />
      </label>
      <button type="button" className="lane-card-main" onClick={() => openItem({ type: "task", id: task.id })}>
        <span className="lane-card-head">
          <span className="lane-card-title">{title}</span>
          <ClaudeMark prov={task.prov} />
          <AssigneeChip userId={task.assignee_id} />
        </span>
        {task.from_outside !== null && <FromOutsideNote kind={task.from_outside} />}
        <span className="lane-card-meta">
          {waiting && <WaitingNote text={waiting} />}
          {item.neededFor > 0 && (
            <span className="needed-for">
              <ArrowRightIcon size={14} />
              Needed for {item.neededFor}
            </span>
          )}
          <DueChip due={task.due_date} done={done} withIcon />
          {item.notes > 0 && (
            <span className="note-chip" title={item.notes === 1 ? "1 linked note" : `${item.notes} linked notes`}>
              <NoteIcon size={14} />
              {item.notes}
              <span className="visually-hidden">{item.notes === 1 ? " linked note" : " linked notes"}</span>
            </span>
          )}
          {showProject && <TaskProject projectId={task.project_id} />}
        </span>
      </button>
      <CardMenu title={title} actions={actions} />
    </li>
  );
});
