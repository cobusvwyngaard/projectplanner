// A task card in a lane: tick box, title, what it waits for and what needs it,
// due date, notes, who. Tapping it opens the item panel; the ⋯ menu moves it.
// Stable hooks for the drag: data-task-id on the card. Space picks a card up (see useCardDrag).

import { memo, type KeyboardEvent, type PointerEvent } from "react";
import type { TaskStage } from "../../shared/stage";
import type { TaskView } from "../../shared/types";
import { ArrowRightIcon, BackIcon, CheckIcon, DownIcon, EyeIcon, LinkIcon, MapIcon, NoteIcon, PlayIcon, TopIcon, UndoIcon, UpIcon } from "../components/icons";
import { AssigneeChip, ClaudeMark, DueChip, FromOutsideNote, TaskProject, WaitingNote } from "../components/ui";
import { setTaskDone } from "../actions";
import { waitingForText } from "../lib/dependencies";
import { taskTitle } from "../lib/items";
import type { LaneTask } from "../lib/lanes";
import { openItem, showInMap } from "../router";
import { usePlanner } from "../store";
import { CardMenu, type MenuAction } from "./CardMenu";
import type { CardFocus } from "./focus";
import { finishTask, moveTask, reopenTask, startTask, stopTask } from "./moves";
import { STAGE_INFO } from "./stages";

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
  focus,
  step,
  chainable,
  onOpen,
  onShowChain,
  onPointerDown,
  onKeyDown,
}: CardHandlers & {
  item: LaneTask;
  /** How the card looks while a task is selected */
  focus: CardFocus;
  /** The card's number in the selected task's chain */
  step: number | null;
  /** The task has dependencies, so it has a chain to show */
  chainable: boolean;
  /** Select the task and open it in the panel */
  onOpen: (task: TaskView) => void;
  onShowChain: (task: TaskView) => void;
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
  if (chainable) actions.push({ id: "chain", label: "Show chain", icon: <LinkIcon size={18} />, run: () => onShowChain(task) });
  actions.push({ id: "open", label: "Open", icon: <EyeIcon size={18} />, run: () => openItem({ type: "task", id: task.id }) });
  actions.push({ id: "map", label: "Show in Map", icon: <MapIcon size={18} />, run: () => showInMap({ type: "task", id: task.id }) });

  return (
    <li
      className={`lane-card lane-card--${stage}${waiting ? " lane-card--waiting" : ""}${drag ? ` lane-card--${drag}` : ""}${focus === "plain" ? "" : ` lane-card--${focus}`}`}
      data-task-id={task.id}
      data-stage={stage}
      aria-label={`${title}, ${STAGE_INFO[stage].label}`}
      data-chain={focus === "plain" ? undefined : focus}
      aria-current={focus === "selected" ? "true" : undefined}
      tabIndex={done ? -1 : 0}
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
      <button type="button" className="lane-card-main" onClick={() => onOpen(task)}>
        <span className="lane-card-head">
          {step !== null && (
            <span className="lane-step" data-step={step}>
              <span aria-hidden="true">{step}</span>
              <span className="visually-hidden">Step {step} of the chain: </span>
            </span>
          )}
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
