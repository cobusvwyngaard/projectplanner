// The List view (SPEC 8; the default on phones): tabs Mine / Theirs /
// Overdue / This week / Done, plus Unassigned and Notes; a label filter;
// tick off inline; tap a row to open it; quick-add at the top.

import { useMemo, useState, type FormEvent } from "react";
import type { Id, Label, NoteView, TaskView } from "../../shared/types";
import { createNote, createTask, setTaskDone } from "../actions";
import { ActorAvatar, AssigneeChip, ClaudeMark, DueChip, FromOutsideNote, ItemLabel, ProjectChip, TaskProject } from "../components/ui";
import { isBoolean, useStoredState } from "../hooks";
import { noteTitle, taskTitle } from "../lib/items";
import { waitingForText } from "../lib/dependencies";
import {
  LIST_TABS,
  isListTab,
  notesForList,
  quickAddAssignee,
  tabCounts,
  tasksForTab,
  type LabelFilter,
  type ListContext,
  type ListTab,
} from "../lib/list";
import { filterTasks, groupByProject, type ProjectFilter } from "../lib/projects";
import { ProjectSelect, ProjectFilterSelect } from "../projects/selects";
import { useProjectFilter } from "../projects/useProjectFilter";
import { openItem } from "../router";
import { usePlanner } from "../store";

const EMPTY: Record<ListTab, string> = {
  mine: "Nothing assigned to you. Enjoy it.",
  theirs: "Nothing assigned to them.",
  overdue: "Nothing is overdue.",
  week: "Nothing is due this week.",
  done: "Nothing ticked off yet.",
  unassigned: "Every open task has someone on it.",
  notes: "No notes yet.",
};

/** Tabs whose quick-add field makes an item that shows up in that tab. */
const QUICK_ADD_TABS: ReadonlySet<ListTab> = new Set(["mine", "theirs", "unassigned", "notes"]);

function isLabelFilter(value: string, labels: ReadonlyMap<Id, Label>): boolean {
  return value === "all" || value === "none" || labels.has(value);
}

export function ListView() {
  const me = usePlanner((s) => s.me);
  const users = usePlanner((s) => s.users);
  const tasks = usePlanner((s) => s.tasks);
  const notes = usePlanner((s) => s.notes);
  const labels = usePlanner((s) => s.labels);
  const today = usePlanner((s) => s.today);
  const [tab, setTab] = useStoredState<ListTab>("planner.list.tab", "mine", isListTab);
  const [filter, setFilter] = useState<LabelFilter>("all");

  const other = useMemo(() => [...users.values()].find((u) => u.id !== me.id) ?? null, [users, me.id]);
  const label: LabelFilter = isLabelFilter(filter, labels) ? filter : "all";
  const ctx: ListContext = useMemo(() => ({ me: me.id, other: other?.id ?? null, today, label }), [me.id, other, today, label]);
  const [projectFilter, setProjectFilter] = useProjectFilter();
  const [grouped, setGrouped] = useStoredState("planner.list.group", false, isBoolean);
  const projects = usePlanner((s) => s.projects);
  const inProjects = useMemo(() => filterTasks(tasks.values(), projectFilter), [tasks, projectFilter]);
  // Notes belong to no project: they stay while every project or "No project"
  // is shown, and make way when the list is narrowed to one project.
  const shownNotes = useMemo(
    () => (projectFilter === "all" || projectFilter === "none" ? [...notes.values()] : []),
    [notes, projectFilter],
  );
  const counts = useMemo(() => tabCounts(inProjects, shownNotes, ctx), [inProjects, shownNotes, ctx]);
  const rows = useMemo(
    () => (tab === "notes" ? notesForList(shownNotes, label) : tasksForTab(tab, inProjects, ctx)),
    [tab, inProjects, shownNotes, label, ctx],
  );
  const groups = useMemo(
    () => (grouped && tab !== "notes" ? groupByProject(rows as TaskView[], projects) : null),
    [grouped, tab, rows, projects],
  );
  const activeLabels = useMemo(
    () => [...labels.values()].filter((l) => l.archived_at === null).sort((a, b) => a.sort_order - b.sort_order),
    [labels],
  );

  const tabLabel = (id: ListTab, text: string) => (id === "theirs" && other ? `${text} (${other.display_name})` : text);

  return (
    <div className="list-view">
      <div className="list-tabs" role="tablist" aria-label="Lists">
        {LIST_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls="list-panel"
            className={`list-tab${tab === t.id ? " list-tab--active" : ""}${t.id === "overdue" && counts.overdue > 0 ? " list-tab--alert" : ""}`}
            onClick={() => setTab(t.id)}
          >
            {tabLabel(t.id, t.label)} <span className="count">{counts[t.id]}</span>
          </button>
        ))}
      </div>

      <div className="list-tools">
        <label className="inline-label">
          <span>Label</span>
          <select className="input select" aria-label="Label" value={label} onChange={(e) => setFilter(e.target.value)}>
            <option value="all">All labels</option>
            <option value="none">No label</option>
            {activeLabels.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </label>
        <ProjectFilterSelect value={projectFilter} onChange={setProjectFilter} />
        <label className="check-row list-group-toggle">
          <input type="checkbox" checked={grouped} onChange={(e) => setGrouped(e.target.checked)} />
          <span>Group by project</span>
        </label>
      </div>

      <div id="list-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {QUICK_ADD_TABS.has(tab) && (
          <QuickAdd key={tab} tab={tab} ctx={ctx} projectFilter={projectFilter} otherName={other?.display_name ?? null} />
        )}
        {rows.length === 0 ? (
          <p className="empty">
            {label === "all" && projectFilter === "all" ? EMPTY[tab] : "Nothing matching these filters here."}
          </p>
        ) : groups ? (
          groups.map((group) => (
            <section key={group.project?.id ?? "none"} className="list-group" aria-label={group.project?.name ?? "No project"}>
              <h3 className="list-group-heading">
                {group.project ? <ProjectChip project={group.project} /> : <span className="muted">No project</span>}
                <span className="count">{group.tasks.length}</span>
              </h3>
              <ul className="rows">
                {group.tasks.map((task) => (
                  <TaskRow key={task.id} task={task} showProject={false} />
                ))}
              </ul>
            </section>
          ))
        ) : (
          <ul className="rows">
            {tab === "notes"
              ? (rows as NoteView[]).map((note) => <NoteRow key={note.id} note={note} />)
              : (rows as TaskView[]).map((task) => <TaskRow key={task.id} task={task} showProject />)}
          </ul>
        )}
      </div>
    </div>
  );
}

function TaskRow({ task, showProject }: { task: TaskView; showProject: boolean }) {
  const done = task.status === "done";
  const title = taskTitle(task);
  const links = usePlanner((s) => s.links);
  const tasks = usePlanner((s) => s.tasks);
  const waiting = !done ? waitingForText({ type: "task", id: task.id }, links.values(), tasks) : null;
  return (
    <li className={`row${done ? " row--done" : ""}`}>
      <label className="row-check" title={done ? "Reopen" : "Tick off"}>
        <input
          type="checkbox"
          checked={done}
          aria-label={done ? `Reopen “${title}”` : `Tick off “${title}”`}
          onChange={(e) => void setTaskDone(task.id, e.target.checked)}
        />
      </label>
      <button type="button" className="row-main" onClick={() => openItem({ type: "task", id: task.id })}>
        <span className="row-title">{title}</span>
        {waiting && <span className="row-excerpt muted">{waiting}</span>}
        <span className="row-meta">
          <ItemLabel labelId={task.label_id} small />
          {showProject && <TaskProject projectId={task.project_id} />}
          <AssigneeChip userId={task.assignee_id} />
          <DueChip due={task.due_date} done={done} />
          {task.from_outside !== null && <FromOutsideNote kind={task.from_outside} />}
          <ClaudeMark prov={task.prov} />
        </span>
      </button>
    </li>
  );
}

function NoteRow({ note }: { note: NoteView }) {
  const colour = usePlanner((s) => (note.label_id ? s.labels.get(note.label_id)?.colour_hex : undefined));
  return (
    <li className="row">
      <span className={`row-swatch${colour ? "" : " row-swatch--plain"}`} style={colour ? { background: colour } : undefined} aria-hidden="true" />
      <button type="button" className="row-main" onClick={() => openItem({ type: "note", id: note.id })}>
        <span className="row-title">{noteTitle(note)}</span>
        {note.title.trim() !== "" && note.body && <span className="row-excerpt">{note.body}</span>}
        <span className="row-meta">
          <ItemLabel labelId={note.label_id} small />
          {note.prov && <ActorAvatar actor={note.prov.created_by} prefix="Created by " />}
        </span>
      </button>
    </li>
  );
}

function QuickAdd({
  tab,
  ctx,
  projectFilter,
  otherName,
}: {
  tab: ListTab;
  ctx: ListContext;
  projectFilter: ProjectFilter;
  otherName: string | null;
}) {
  const [text, setText] = useState("");
  // The project the list is narrowed to, unless another is chosen.
  const [chosen, setChosen] = useState<string | null | undefined>(undefined);
  const projectId = chosen !== undefined ? chosen : projectFilter === "all" || projectFilter === "none" ? null : projectFilter;
  const [busy, setBusy] = useState(false);
  const isNote = tab === "notes";
  const placeholder = isNote
    ? "Add a note…"
    : tab === "mine"
      ? "Add a task for yourself…"
      : tab === "theirs" && otherName
        ? `Add a task for ${otherName}…`
        : "Add a task…";
  // A chosen label filter applies to the new item so it shows in this list.
  const labelId = ctx.label === "all" ? undefined : ctx.label === "none" ? null : ctx.label;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const title = text.trim();
    if (!title || busy) return;
    setBusy(true);
    const created = isNote
      ? await createNote({ title, ...(labelId !== undefined && { label_id: labelId }) })
      : await createTask({
          title,
          assignee_id: quickAddAssignee(tab, ctx),
          project_id: projectId,
          ...(labelId !== undefined && { label_id: labelId }),
        });
    setBusy(false);
    // On failure the text stays in the field.
    if (created) setText("");
  };

  return (
    <form className="quick-add" onSubmit={(e) => void submit(e)}>
      <input
        className="input"
        value={text}
        placeholder={placeholder}
        aria-label={placeholder.replace("…", "")}
        maxLength={200}
        onChange={(e) => setText(e.target.value)}
      />
      {!isNote && <ProjectSelect value={projectId} onChange={setChosen} label="Project for the new task" hideLabel />}
      <button type="submit" className="button button--primary" disabled={busy || text.trim() === ""}>
        Add
      </button>
    </form>
  );
}
