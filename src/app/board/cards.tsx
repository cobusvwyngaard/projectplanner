// Canvas cards. Each card reads its own row from the store, so a change to
// one item redraws one card; React Flow only sees ids and positions.

import { Handle, NodeResizer, Position, type NodeProps } from "@xyflow/react";
import { memo, type CSSProperties, type MouseEvent } from "react";
import { textColourFor } from "../../shared/colour";
import { NOTE_SIZE, resizeNote, setTaskDone, unplaceTask } from "../actions";
import { CheckIcon, ClaudeIcon, CloseIcon } from "../components/icons";
import { ActorAvatar, AssigneeChip, ClaudeMark, DueChip, FromOutsideNote, ItemLabel, TaskProject, WaitingNote } from "../components/ui";
import type { NoteNode, TaskNode } from "../lib/board";
import { noteTitle, taskTitle } from "../lib/items";
import { waitingForText } from "../lib/dependencies";
import { usePlanner } from "../store";

const stop = (e: MouseEvent) => e.stopPropagation();

/** Characters of a note's text drawn on the card; the card clips what does not fit. */
const BODY_EXCERPT = 600;

/** The label's colour for the sticky; the light-mode text colour comes with it (dark mode mixes its own, see styles.css). */
type FillStyle = CSSProperties & { "--fill": string; "--fill-ink": string };
const fillStyle = (hex: string): FillStyle => ({ "--fill": hex, "--fill-ink": textColourFor(hex) });

function Handles() {
  return (
    <>
      <Handle type="target" position={Position.Left} className="handle" />
      <Handle type="source" position={Position.Right} className="handle" />
    </>
  );
}

export const NoteCard = memo(function NoteCard({ data, selected }: NodeProps<NoteNode>) {
  const note = usePlanner((s) => s.notes.get(data.id));
  const label = usePlanner((s) => (note?.label_id ? s.labels.get(note.label_id) : undefined));
  if (!note) return null;
  const byClaude = note.prov?.created_by.kind === "claude";
  return (
    <>
      <NodeResizer
        isVisible={selected}
        minWidth={NOTE_SIZE.minWidth}
        minHeight={NOTE_SIZE.minHeight}
        maxWidth={NOTE_SIZE.maxWidth}
        maxHeight={NOTE_SIZE.maxHeight}
        lineClassName="resize-line"
        handleClassName="resize-handle"
        onResizeEnd={(_event, params) => void resizeNote(note.id, params)}
      />
      <Handles />
      <article
        className={`note-card${label ? " label-fill" : " note-card--plain"}${byClaude ? " note-card--claude" : ""}`}
        style={label ? fillStyle(label.colour_hex) : undefined}
      >
        <h3 className="note-title">{noteTitle(note)}</h3>
        {note.body && note.title.trim() !== "" && <p className="note-body">{note.body.slice(0, BODY_EXCERPT)}</p>}
        <footer className="card-footer">
          {byClaude && (
            <span className="note-claude">
              <ClaudeIcon size={12} />
              <span className="visually-hidden">Created by </span>Claude
            </span>
          )}
          {label && <span className="card-label">{label.name}</span>}
          {note.prov && <ActorAvatar actor={note.prov.created_by} prefix="Created by " />}
        </footer>
      </article>
    </>
  );
});

export const TaskCard = memo(function TaskCard({ data }: NodeProps<TaskNode>) {
  const task = usePlanner((s) => s.tasks.get(data.id));
  const links = usePlanner((s) => s.links);
  const tasks = usePlanner((s) => s.tasks);
  if (!task) return null;
  const done = task.status === "done";
  const title = taskTitle(task);
  const waiting = !done ? waitingForText({ type: "task", id: task.id }, links.values(), tasks) : null;
  return (
    <>
      <Handles />
      <article className={`task-card${done ? " task-card--done" : ""}`}>
        <div className="task-head">
          <label className="task-check nodrag" onClick={stop} title={done ? "Reopen" : "Tick off"}>
            <input
              type="checkbox"
              checked={done}
              aria-label={done ? `Reopen “${title}”` : `Tick off “${title}”`}
              onChange={(e) => void setTaskDone(task.id, e.target.checked)}
            />
            <CheckIcon size={14} className="task-check-tick" />
          </label>
          <h3 className="task-title">{title}</h3>
        </div>
        {task.from_outside !== null && <FromOutsideNote kind={task.from_outside} />}
        <div className="card-meta">
          <div className="card-meta-info">
            {waiting && <WaitingNote text={waiting} />}
            <DueChip due={task.due_date} done={done} withIcon />
            <ItemLabel labelId={task.label_id} small />
            <TaskProject projectId={task.project_id} />
          </div>
          <div className="card-meta-who">
            <ClaudeMark prov={task.prov} />
            <AssigneeChip userId={task.assignee_id} />
          </div>
        </div>
        <button
          type="button"
          className="card-remove nodrag"
          title="Remove from board"
          aria-label={`Remove “${title}” from the board`}
          onClick={(e) => {
            e.stopPropagation();
            void unplaceTask(task.id);
          }}
        >
          <CloseIcon />
        </button>
      </article>
    </>
  );
});
