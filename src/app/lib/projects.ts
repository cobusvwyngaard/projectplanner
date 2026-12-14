// Projects in the app: the order they are shown in, the project filter of the
// Board and the List view, what a project holds, and the List view's grouping.

import type { Id, LocalDate, Project, TaskView } from "../../shared/types";
import { byDue } from "./list";

/** "all" (every task), "none" (tasks in no project) or a project id. */
export type ProjectFilter = "all" | "none" | Id;

/** The name of the address parameter that keeps the project filter. */
export const PROJECT_PARAM = "project";

export function bySortOrder(a: Project, b: Project): number {
  return a.sort_order - b.sort_order || a.name.localeCompare(b.name);
}

/** Projects that are not archived, in the order people arranged them. */
export function activeProjectList(projects: ReadonlyMap<Id, Project>): Project[] {
  return [...projects.values()].filter((p) => p.archived_at === null).sort(bySortOrder);
}

/** Archived projects, by name. */
export function archivedProjectList(projects: ReadonlyMap<Id, Project>): Project[] {
  return [...projects.values()].filter((p) => p.archived_at !== null).sort((a, b) => a.name.localeCompare(b.name));
}

/** The filter an address asks for; anything that is not a known project counts as "all". */
export function parseProjectFilter(value: string | null, projects: ReadonlyMap<Id, Project>): ProjectFilter {
  if (value === "none") return "none";
  return value !== null && projects.has(value) ? value : "all";
}

export function projectMatches(projectId: Id | null | undefined, filter: ProjectFilter): boolean {
  if (filter === "all") return true;
  if (filter === "none") return (projectId ?? null) === null;
  return projectId === filter;
}

/** The tasks a project filter lets through. */
export function filterTasks(tasks: Iterable<TaskView>, filter: ProjectFilter): TaskView[] {
  return [...tasks].filter((t) => projectMatches(t.project_id, filter));
}

export interface ProjectSummary {
  open: number;
  done: number;
  /** The earliest due date among the open tasks, or null */
  nextDue: LocalDate | null;
  /** The open tasks, earliest due first */
  openTasks: TaskView[];
}

/** What a project holds: its task counts, its next due date and its open tasks. */
export function summariseProject(projectId: Id, tasks: Iterable<TaskView>): ProjectSummary {
  const inProject = [...tasks].filter((t) => t.project_id === projectId);
  const openTasks = inProject.filter((t) => t.status === "open").sort(byDue);
  const next = openTasks.find((t) => t.due_date !== null);
  return {
    open: openTasks.length,
    done: inProject.length - openTasks.length,
    nextDue: next?.due_date ?? null,
    openTasks,
  };
}

export interface TaskGroup {
  /** The project, or null for tasks in no project */
  project: Project | null;
  tasks: TaskView[];
}

/**
 * Tasks grouped by project, in the order of the projects (archived ones after
 * the active ones), with tasks in no project last. Each group keeps the order
 * the tasks came in; empty groups are left out.
 */
export function groupByProject(tasks: readonly TaskView[], projects: ReadonlyMap<Id, Project>): TaskGroup[] {
  const ordered = [...activeProjectList(projects), ...archivedProjectList(projects)];
  const groups: TaskGroup[] = ordered.map((project) => ({
    project,
    tasks: tasks.filter((t) => t.project_id === project.id),
  }));
  groups.push({ project: null, tasks: tasks.filter((t) => t.project_id === null || !projects.has(t.project_id)) });
  return groups.filter((g) => g.tasks.length > 0);
}
