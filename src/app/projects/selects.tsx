// Project drop-downs: the filter of the Board and the List view, and the
// choice of a task's project (in the item panel and the create-task forms).

import { useId, useMemo } from "react";
import type { Id, Project } from "../../shared/types";
import { activeProjectList, type ProjectFilter } from "../lib/projects";
import { usePlanner } from "../store";

/** Active projects in their order, plus the current project even if it is archived. */
export function useProjectOptions(current: Id | null): Project[] {
  const projects = usePlanner((s) => s.projects);
  return useMemo(() => {
    const active = activeProjectList(projects);
    const kept = current === null ? undefined : projects.get(current);
    return kept && kept.archived_at !== null ? [...active, kept] : active;
  }, [projects, current]);
}

/** All projects / No project / one project. */
export function ProjectFilterSelect({ value, onChange }: { value: ProjectFilter; onChange: (filter: ProjectFilter) => void }) {
  const projects = usePlanner((s) => s.projects);
  const active = useMemo(() => activeProjectList(projects), [projects]);
  // A filter on a project that has since been archived still shows its tasks.
  const archived = value !== "all" && value !== "none" ? projects.get(value) : undefined;
  return (
    <label className="inline-label">
      <span>Project</span>
      <select className="input select" aria-label="Project" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="all">All projects</option>
        <option value="none">No project</option>
        {active.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
        {archived && archived.archived_at !== null && <option value={archived.id}>{archived.name} (archived)</option>}
      </select>
    </label>
  );
}

/** The project of a task: "No project" or one of the active projects. */
export function ProjectSelect({
  value,
  onChange,
  disabled = false,
  label = "Project",
  hideLabel = false,
}: {
  value: Id | null;
  onChange: (id: Id | null) => void;
  disabled?: boolean;
  label?: string;
  /** Keep the label for screen readers only, for a select that sits in a row of controls */
  hideLabel?: boolean;
}) {
  const id = useId();
  const options = useProjectOptions(value);
  return (
    <div className="field">
      <label className={hideLabel ? "visually-hidden" : "field-label"} htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        className="input select"
        value={value ?? ""}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value === "" ? null : e.target.value)}
      >
        <option value="">No project</option>
        {options.map((p) => (
          <option key={p.id} value={p.id}>
            {p.archived_at === null ? p.name : `${p.name} (archived)`}
          </option>
        ))}
      </select>
    </div>
  );
}
