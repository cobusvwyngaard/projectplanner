// The Projects page: create, rename, recolour, date and archive projects, and
// see what each holds. A project is a grouping, like a label with a due date;
// which tasks belong to it is chosen on the task.

import { useId, useMemo, useState, type FormEvent } from "react";
import { PRESET_COLOURS } from "../../shared/colour";
import { formatDue } from "../../shared/format";
import type { Project } from "../../shared/types";
import { createProject, setProjectArchived, updateProject } from "../actions";
import { DueChip, ProjectChip } from "../components/ui";
import { useDraft } from "../hooks";
import { activeProjectList, archivedProjectList, summariseProject } from "../lib/projects";
import { taskTitle } from "../lib/items";
import { DueDateField } from "../panel/fields";
import { openItem } from "../router";
import { ColourPicker } from "../settings/ColourPicker";
import { usePlanner } from "../store";

const NAME_MAX = 60;
const FIRST_PRESET = PRESET_COLOURS[0]?.hex ?? "#fde68a";

const nameProblem = (name: string) => (name.trim() === "" ? "Give the project a name." : null);

export function ProjectsView() {
  const projects = usePlanner((s) => s.projects);
  const active = useMemo(() => activeProjectList(projects), [projects]);
  const archived = useMemo(() => archivedProjectList(projects), [projects]);
  return (
    <div className="page projects-view">
      <header className="page-head">
        <h1>Projects</h1>
      </header>
      <p className="muted">
        A project groups tasks, like a label does, and can have a due date. A task is in at most one project; choose it
        on the task.
      </p>
      <NewProjectForm />
      {active.length === 0 ? (
        <p className="empty">No projects yet. Create one above.</p>
      ) : (
        <ul className="project-list" aria-label="Projects">
          {active.map((project) => (
            <ProjectCard key={project.id} project={project} />
          ))}
        </ul>
      )}
      {archived.length > 0 && (
        <section className="archived-projects" aria-labelledby="archived-projects-heading">
          <h2 id="archived-projects-heading">Archived projects</h2>
          <p className="muted small">Their tasks stay in them and show them. An archived project cannot be given to other tasks.</p>
          <ul className="project-list">
            {archived.map((project) => (
              <ArchivedProject key={project.id} project={project} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function NewProjectForm() {
  const nameId = useId();
  const [name, setName] = useState("");
  const [colour, setColour] = useState(FIRST_PRESET);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    const created = await createProject({ name: trimmed, colour_hex: colour });
    setBusy(false);
    // On failure the name and colour stay as they were typed.
    if (created) setName("");
  };

  return (
    <form className="new-project" onSubmit={(e) => void submit(e)} aria-labelledby={`${nameId}-heading`}>
      <h2 id={`${nameId}-heading`}>New project</h2>
      <div className="field">
        <label className="field-label" htmlFor={nameId}>
          Name
        </label>
        <input
          id={nameId}
          className="input"
          value={name}
          maxLength={NAME_MAX}
          placeholder="For example Kitchen rebuild"
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <ColourPicker value={colour} onChange={setColour} legend="Colour" />
      <div className="button-row">
        <button type="submit" className="button button--primary" disabled={busy || name.trim() === ""}>
          {busy ? "Creating…" : "Create project"}
        </button>
      </div>
    </form>
  );
}

function ProjectCard({ project }: { project: Project }) {
  const tasks = usePlanner((s) => s.tasks);
  const today = usePlanner((s) => s.today);
  const summary = useMemo(() => summariseProject(project.id, tasks.values()), [project.id, tasks]);
  const [editing, setEditing] = useState(false);
  const name = useDraft(
    project.name,
    async (next) => (await updateProject(project.id, { name: next.trim() })) !== undefined,
    nameProblem,
  );
  const description = useDraft(
    project.description ?? "",
    async (next) => (await updateProject(project.id, { description: next.trim() === "" ? null : next })) !== undefined,
  );
  const headingId = useId();
  return (
    <li className="project-card" aria-labelledby={headingId}>
      <div className="project-card-head">
        <h2 className="project-card-title" id={headingId}>
          <ProjectChip project={project} />
        </h2>
        <div className="project-card-actions">
          <button type="button" className="button button--small" aria-expanded={editing} onClick={() => setEditing((open) => !open)}>
            {editing ? "Done editing" : `Edit ${project.name}`}
          </button>
          <button type="button" className="button button--small button--quiet" onClick={() => void setProjectArchived(project.id, true)}>
            Archive {project.name}
          </button>
        </div>
      </div>
      <p className="project-counts small">
        <span>{summary.open} open</span> · <span>{summary.done} done</span> ·{" "}
        <span>{summary.nextDue === null ? "No due date on an open task" : `Next due ${formatDue(summary.nextDue, today)}`}</span>
        {project.due_date !== null && (
          <>
            {" "}
            · <span>Project due {formatDue(project.due_date, today)}</span>
          </>
        )}
      </p>
      {project.description !== null && project.description !== "" && !editing && <p className="project-description">{project.description}</p>}
      {editing && (
        <div className="project-edit">
          <div className="field">
            <label className="field-label" htmlFor={`${headingId}-name`}>
              Name
            </label>
            <input
              id={`${headingId}-name`}
              className="input"
              value={name.draft}
              maxLength={NAME_MAX}
              aria-invalid={name.error ? true : undefined}
              onChange={(e) => name.change(e.target.value)}
              onBlur={() => void name.commit()}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void name.commit();
                }
              }}
            />
            {name.error && (
              <p className="field-error" role="alert">
                {name.error}
              </p>
            )}
          </div>
          <div className="field">
            <label className="field-label" htmlFor={`${headingId}-description`}>
              Description
            </label>
            <textarea
              id={`${headingId}-description`}
              className="input textarea"
              rows={3}
              value={description.draft}
              onChange={(e) => description.change(e.target.value)}
              onBlur={() => void description.commit()}
            />
          </div>
          <DueDateField
            value={project.due_date}
            onSave={async (due) => (await updateProject(project.id, { due_date: due })) !== undefined}
          />
          <RecolourForm project={project} />
        </div>
      )}
      {summary.openTasks.length === 0 ? (
        <p className="muted small">No open tasks in this project.</p>
      ) : (
        <ul className="rows project-tasks" aria-label={`Open tasks in ${project.name}`}>
          {summary.openTasks.map((task) => (
            <li key={task.id} className="row">
              <button type="button" className="row-main" onClick={() => openItem({ type: "task", id: task.id })}>
                <span className="row-title">{taskTitle(task)}</span>
                <span className="row-meta">
                  <DueChip due={task.due_date} done={false} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function RecolourForm({ project }: { project: Project }) {
  const [colour, setColour] = useState(project.colour_hex);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    await updateProject(project.id, { colour_hex: colour });
    setBusy(false);
  };
  return (
    <div className="recolour">
      <ColourPicker value={colour} onChange={setColour} legend={`New colour for ${project.name}`} />
      <div className="button-row">
        <button type="button" className="button button--primary" disabled={busy || colour === project.colour_hex} onClick={() => void save()}>
          Save colour
        </button>
      </div>
    </div>
  );
}

function ArchivedProject({ project }: { project: Project }) {
  const tasks = usePlanner((s) => s.tasks);
  const summary = useMemo(() => summariseProject(project.id, tasks.values()), [project.id, tasks]);
  return (
    <li className="project-card project-card--archived">
      <div className="project-card-head">
        <ProjectChip project={project} />
        <span className="muted small">
          {summary.open} open · {summary.done} done
        </span>
        <button type="button" className="button button--small" onClick={() => void setProjectArchived(project.id, false)}>
          Unarchive {project.name}
        </button>
      </div>
    </li>
  );
}
