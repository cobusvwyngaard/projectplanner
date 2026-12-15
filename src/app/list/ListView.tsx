// The List view (SPEC 8; the default on phones): tabs Mine / Theirs /
// Overdue / This week / Done, plus Unassigned and Notes; a label filter;
// tick off inline; tap a row to open it; quick-add at the top.

import { useMemo, useState, type FormEvent } from "react";
import type { Id, Label, NoteView, TaskView } from "../../shared/types";
import { createNote, createTask, setTaskDone } from "../actions";
import { CheckIcon, FilterIcon, PlusIcon } from "../components/icons";
import { ActorAvatar, AssigneeChip, ClaudeMark, DueChip, EmptyState, FromOutsideNote, ItemLabel, TaskProject, TimeAgo, WaitingNote } from "../components/ui";
import { isBoolean, useIsPhone, useStoredState } from "../hooks";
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

/** What an empty tab says; the Overdue tab has its own empty state. */
const EMPTY: Record<Exclude<ListTab, "overdue">, string> = {
  mine: "Nothing assigned to you. Enjoy it.",
  theirs: "Nothing assigned to them.",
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

  const phone = useIsPhone();
  // "x of y done" counts every task in the project, whatever the tabs and filters show.
  const projectTotals = useMemo(() => {
    const totals = new Map<Id, { done: number; all: number }>();
    for (const t of tasks.values()) {
      if (t.project_id === null) continue;
      const entry = totals.get(t.project_id) ?? { done: 0, all: 0 };
      entry.all += 1;
      if (t.status === "done") entry.done += 1;
      totals.set(t.project_id, entry);
    }
    return totals;
  }, [tasks]);

  const taskList = (list: readonly TaskView[], name: string, showProject: boolean) =>
    phone ? (
      <ul className="rows">
        {list.map((task) => (
          <TaskRow key={task.id} task={task} showProject={showProject} />
        ))}
      </ul>
    ) : (
      <TaskTable tasks={list} name={name} showProject={showProject} />
    );

  return (
    <div className="list-view">
      <div className="list-bar">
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
            <span className="visually-hidden">Label</span>
            <FilterIcon size={18} />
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
      </div>

      <div id="list-panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {QUICK_ADD_TABS.has(tab) && (
          <QuickAdd key={tab} tab={tab} ctx={ctx} projectFilter={projectFilter} otherName={other?.display_name ?? null} />
        )}
        {rows.length === 0 ? (
          tab === "overdue" && label === "all" && projectFilter === "all" ? (
            <EmptyState
              icon={<CheckIcon size={28} />}
              tone="success"
              title="Nothing overdue"
              actions={
                <button type="button" className="button" onClick={() => setTab("week")}>
                  See what's due this week
                </button>
              }
            >
              Every open task is on time.
            </EmptyState>
          ) : (
            <p className="empty">
              {tab !== "overdue" && label === "all" && projectFilter === "all" ? EMPTY[tab] : "Nothing matching these filters here."}
            </p>
          )
        ) : groups ? (
          groups.map((group) => {
            const totals = group.project ? projectTotals.get(group.project.id) : undefined;
            const name = group.project?.name ?? "No project";
            return (
              <section key={group.project?.id ?? "none"} className="list-group" aria-label={name}>
                <div className="list-group-head">
                  <span
                    className={`list-group-swatch${group.project ? "" : " list-group-swatch--none"}`}
                    style={group.project ? { background: group.project.colour_hex } : undefined}
                    aria-hidden="true"
                  />
                  <h3 className="list-group-heading">{name}</h3>
                  <span className="list-group-sub">
                    {totals ? `${totals.done} of ${totals.all} done` : `${group.tasks.length} open`}
                    {group.project !== null && group.project.archived_at !== null && " · archived"}
                  </span>
                </div>
                {taskList(group.tasks, name, false)}
              </section>
            );
          })
        ) : tab === "notes" ? (
          <ul className="rows">
            {(rows as NoteView[]).map((note) => (
              <NoteRow key={note.id} note={note} />
            ))}
          </ul>
        ) : (
          taskList(rows as TaskView[], "Tasks", true)
        )}
      </div>
    </div>
  );
}

/** What a task row says about itself beyond its title: who changed it last, and when. */
function ChangedBy({ prov }: { prov: TaskView["prov"] }) {
  if (!prov) return <span className="faint">—</span>;
  return (
    <span className="list-changed">
      <ActorAvatar actor={prov.changed_by} prefix="Changed by " />
      <TimeAgo ts={prov.changed_at} />
    </span>
  );
}

/** The desktop List: one plain table of tasks, with the tick box and the title in the first column. */
function TaskTable({ tasks: list, name, showProject }: { tasks: readonly TaskView[]; name: string; showProject: boolean }) {
  const links = usePlanner((s) => s.links);
  const all = usePlanner((s) => s.tasks);
  return (
    <table className="list-table" aria-label={name}>
      <thead>
        <tr>
          <th scope="col" className="list-col-task">Task</th>
          <th scope="col" className="list-col-due">Due</th>
          <th scope="col" className="list-col-who">Who</th>
          <th scope="col" className="list-col-waits">Waits on</th>
          <th scope="col" className="list-col-label">Label</th>
          <th scope="col" className="list-col-changed">Changed</th>
        </tr>
      </thead>
      <tbody>
        {list.map((task) => {
          const done = task.status === "done";
          const title = taskTitle(task);
          const waiting = !done ? waitingForText({ type: "task", id: task.id }, links.values(), all) : null;
          return (
            <tr key={task.id} className={`row${done ? " row--done" : ""}`}>
              <td>
                <div className="list-task-cell">
                  <TaskCheck taskId={task.id} done={done} title={title} />
                  <button type="button" className="list-task-title" onClick={() => openItem({ type: "task", id: task.id })}>
                    {title}
                  </button>
                  <ClaudeMark prov={task.prov} />
                  {showProject && <TaskProject projectId={task.project_id} />}
                  {task.from_outside !== null && <FromOutsideNote kind={task.from_outside} />}
                </div>
              </td>
              <td>{task.due_date === null ? <span className="faint">—</span> : <DueChip due={task.due_date} done={done} withIcon />}</td>
              <td>{task.assignee_id === null ? <span className="faint">—</span> : <AssigneeChip userId={task.assignee_id} />}</td>
              <td>{waiting ? <WaitingNote text={waiting} /> : <span className="faint">—</span>}</td>
              <td>{task.label_id === null ? <span className="faint">—</span> : <ItemLabel labelId={task.label_id} small />}</td>
              <td>
                <ChangedBy prov={task.prov} />
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** The round tick box of a task; the checkbox stays the real, focusable control. */
function TaskCheck({ taskId, done, title }: { taskId: Id; done: boolean; title: string }) {
  return (
    <label className="row-check task-check" title={done ? "Reopen" : "Tick off"}>
      <input
        type="checkbox"
        checked={done}
        aria-label={done ? `Reopen “${title}”` : `Tick off “${title}”`}
        onChange={(e) => void setTaskDone(taskId, e.target.checked)}
      />
      <CheckIcon size={14} className="task-check-tick" />
    </label>
  );
}

/** The phone List: a row of at least 56 px, with a second line for the due date, what it waits on and the label. */
function TaskRow({ task, showProject }: { task: TaskView; showProject: boolean }) {
  const done = task.status === "done";
  const title = taskTitle(task);
  const links = usePlanner((s) => s.links);
  const tasks = usePlanner((s) => s.tasks);
  const waiting = !done ? waitingForText({ type: "task", id: task.id }, links.values(), tasks) : null;
  return (
    <li className={`row${done ? " row--done" : ""}`}>
      <TaskCheck taskId={task.id} done={done} title={title} />
      <button type="button" className="row-main" onClick={() => openItem({ type: "task", id: task.id })}>
        <span className="row-body">
          <span className="row-title">{title}</span>
          <span className="row-meta">
            <DueChip due={task.due_date} done={done} withIcon />
            {waiting && <WaitingNote text={waiting} />}
            <ItemLabel labelId={task.label_id} small />
            {showProject && <TaskProject projectId={task.project_id} />}
            {task.from_outside !== null && <FromOutsideNote kind={task.from_outside} />}
            <ClaudeMark prov={task.prov} />
          </span>
        </span>
        <AssigneeChip userId={task.assignee_id} />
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
        <span className="row-body">
          <span className="row-title">{noteTitle(note)}</span>
          {note.title.trim() !== "" && note.body && <span className="row-excerpt">{note.body}</span>}
          <span className="row-meta">
            <ItemLabel labelId={note.label_id} small />
          </span>
        </span>
        {note.prov && <ActorAvatar actor={note.prov.created_by} prefix="Created by " />}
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
        className="input quick-add-input"
        value={text}
        placeholder={placeholder}
        aria-label={placeholder.replace("…", "")}
        maxLength={200}
        onChange={(e) => setText(e.target.value)}
      />
      {!isNote && <ProjectSelect value={projectId} onChange={setChosen} label="Project for the new task" hideLabel />}
      <kbd className="kbd quick-add-hint" aria-hidden="true">
        Enter
      </kbd>
      <button type="submit" className="quick-add-submit" aria-label="Add" disabled={busy || text.trim() === ""}>
        <PlusIcon size={20} />
      </button>
    </form>
  );
}
