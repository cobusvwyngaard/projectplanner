// A card of the Sequence view: a task (title, person, stage as icon and word,
// what it waits for, due date) or a folded chain ("Chain of N") that opens on
// a press. Tapping a task opens the item panel and selects it, so its chain
// lights up; the small chain button selects without opening the panel.
// The look is the Lanes card's (lanes.css), so the two views read as one family.

import type { CSSProperties } from "react";
import { taskStage } from "../../shared/stage";
import type { TaskView } from "../../shared/types";
import { ArrowRightIcon, ChevronRightIcon, LinkIcon, MinusIcon } from "../components/icons";
import { AssigneeChip, ClaudeMark, DueChip, FromOutsideNote, WaitingNote } from "../components/ui";
import { STAGE_INFO } from "../lanes/stages";
import { openPrerequisiteIds, waitingForText } from "../lib/dependencies";
import { taskTitle } from "../lib/items";
import type { SequenceNode } from "../lib/sequence";
import { openItem } from "../router";
import { usePlanner } from "../store";
import type { NodeFocus } from "./focus";

export interface CardProps {
  node: SequenceNode;
  state: NodeFocus;
  /** The place in the selected chain, from 1 */
  number: number | null;
  onSelect: (id: string | null) => void;
  /** Open a folded chain */
  onUnfold: (nodeId: string) => void;
  /** Present on the first task of an open chain: fold it back into one node */
  onFold: (() => void) | null;
  /** The wide diagram sets the position and size of a card */
  style?: CSSProperties;
}

function chainClass(state: NodeFocus): string {
  return state === "plain" ? "" : ` seq-card--${state}`;
}

function OrderNumber({ value }: { value: number | null }) {
  if (value === null) return null;
  return (
    <span className="seq-number" aria-hidden="true">
      {value}
    </span>
  );
}

function TaskCard({ task, state, number, onSelect, onFold, style }: Omit<CardProps, "node" | "onUnfold"> & { task: TaskView }) {
  const links = usePlanner((s) => s.links);
  const tasks = usePlanner((s) => s.tasks);
  const done = task.status === "done";
  const ref = { type: "task", id: task.id } as const;
  const stage = taskStage(task, openPrerequisiteIds(ref, links.values(), tasks).length);
  const { label, Icon } = STAGE_INFO[stage];
  const waiting = done ? null : waitingForText(ref, links.values(), tasks);
  const title = taskTitle(task);
  const selected = state === "selected";
  return (
    <li
      className={`lane-card seq-card lane-card--${stage}${waiting ? " lane-card--waiting" : ""}${chainClass(state)}`}
      data-task-id={task.id}
      data-stage={stage}
      data-focus={state}
      style={style}
    >
      <button
        type="button"
        className="lane-card-main seq-card-main"
        aria-current={selected ? "true" : undefined}
        onClick={() => {
          onSelect(task.id);
          openItem(ref);
        }}
      >
        <span className="lane-card-head">
          <OrderNumber value={number} />
          <span className="lane-card-title">{title}</span>
          <ClaudeMark prov={task.prov} />
          <AssigneeChip userId={task.assignee_id} />
        </span>
        {task.from_outside !== null && <FromOutsideNote kind={task.from_outside} />}
        <span className="lane-card-meta">
          {/* A waiting task says so (hourglass and "Waiting for") in its note, so the stage word is not repeated; a doing task that still waits shows both. */}
          {stage !== "waiting" && (
            <span className="seq-stage">
              <Icon size={14} />
              {label}
            </span>
          )}
          {waiting && <WaitingNote text={waiting} />}
          <DueChip due={task.due_date} done={done} withIcon />
        </span>
      </button>
      <span className="seq-card-actions">
        <button
          type="button"
          className="icon-button seq-chain-button"
          aria-pressed={selected}
          aria-label={selected ? `Clear the chain of “${title}”` : `Show the chain of “${title}”`}
          title={selected ? "Clear the chain" : "Show the chain"}
          onClick={() => onSelect(selected ? null : task.id)}
        >
          <LinkIcon size={18} />
        </button>
        {onFold && (
          <button type="button" className="icon-button seq-fold" aria-label={`Fold the chain from “${title}” into one step`} title="Fold this chain into one step" onClick={onFold}>
            <MinusIcon size={18} />
          </button>
        )}
      </span>
    </li>
  );
}

function ChainCard({ node, state, number, onUnfold, style }: Pick<CardProps, "node" | "state" | "number" | "onUnfold" | "style">) {
  const first = node.tasks[0];
  const last = node.tasks[node.tasks.length - 1];
  const done = node.tasks.filter((t) => t.status === "done").length;
  return (
    <li
      className={`lane-card seq-card seq-card--folded${node.tasks.every((t) => t.status === "done") ? " lane-card--done" : " lane-card--ready"}${chainClass(state)}`}
      data-chain-id={node.id}
      data-focus={state}
      style={style}
    >
      <button type="button" className="lane-card-main seq-card-main" aria-expanded="false" onClick={() => onUnfold(node.id)}>
        <span className="lane-card-head">
          <OrderNumber value={number} />
          <span className="lane-card-title">Chain of {node.tasks.length}</span>
          <ChevronRightIcon size={18} />
        </span>
        <span className="lane-card-meta">
          <span className="seq-stage">
            <ArrowRightIcon size={14} />
            {done} of {node.tasks.length} done
          </span>
        </span>
        {first && last && (
          <span className="seq-chain-ends">
            {taskTitle(first)} → {taskTitle(last)}
          </span>
        )}
      </button>
    </li>
  );
}

export function SequenceCard(props: CardProps) {
  const only = props.node.tasks[0];
  if (props.node.kind === "chain" || !only) return <ChainCard {...props} />;
  return <TaskCard {...props} task={only} />;
}
