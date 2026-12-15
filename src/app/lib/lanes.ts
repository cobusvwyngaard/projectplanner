// The Lanes board as data (docs/board-redesign.md sections 2.2 and 2.3): the
// visible tasks sorted into rows (projects) and lanes (stages), in the order
// each lane shows them. Pure, so it is unit tested; the view only draws it.

import { RANK_STEP, countOpenPrerequisites, needsRenormalise, rankBetween, taskStage, type TaskStage } from "../../shared/stage";
import type { Id, Link, NoteView, Project, TaskView, User } from "../../shared/types";
import { linkEnds, taskDependencies } from "./dependencies";
import { activeProjectList, archivedProjectList, projectMatches, type ProjectFilter } from "./projects";

/** The lanes, left to right, in the order work flows. */
export const STAGES: readonly TaskStage[] = ["waiting", "ready", "doing", "done"];

/** How far back the Done lane goes by default. */
export const DONE_WINDOW_DAYS = 7;

/** "everyone", "mine", or the id of one person. */
export type PersonFilter = "everyone" | "mine" | Id;

export interface LaneTask {
  task: TaskView;
  stage: TaskStage;
  /** The open, live prerequisites (what the task waits for), in link order */
  waitsFor: TaskView[];
  /** How many open tasks wait for this one */
  neededFor: number;
  /** How many live notes are linked to this task */
  notes: number;
}

export interface Lane {
  stage: TaskStage;
  tasks: LaneTask[];
  /** Done tasks older than the window that are not shown (Done only) */
  older: number;
}

export interface LaneRow {
  /** The project id, "none" for tasks in no project, or "all" when grouping is off */
  key: string;
  /** The project; null for "No project" and for the single ungrouped row */
  project: Project | null;
  lanes: Record<TaskStage, Lane>;
  /** Tasks of the project that are done, and all its tasks (any person, any age) */
  done: number;
  total: number;
}

export interface LanesModel {
  rows: LaneRow[];
  /** Tasks shown per lane, across all rows */
  counts: Record<TaskStage, number>;
  /** Done tasks hidden because they are older than the window */
  olderDone: number;
  /** Tasks that can be started right now */
  readyNow: number;
  /** The stage of every live task, also those a filter hides (for chains that cross filters) */
  stages: ReadonlyMap<Id, TaskStage>;
}

export interface LanesInput {
  tasks: ReadonlyMap<Id, TaskView>;
  links: Iterable<Link>;
  notes: ReadonlyMap<Id, NoteView>;
  projects: ReadonlyMap<Id, Project>;
  /** The signed-in person, for the "mine" filter */
  me: Id;
  person: PersonFilter;
  project: ProjectFilter;
  grouped: boolean;
  now: Date;
  /** Show done tasks older than the window too */
  showOlderDone: boolean;
  /** Show only the tasks that can be started now ("Ready now") */
  readyOnly?: boolean;
}

/** The first moment (as the stored timestamps are written) that counts as recent enough for Done. */
export function doneCutoff(now: Date): string {
  return new Date(now.getTime() - DONE_WINDOW_DAYS * 86_400_000).toISOString();
}

function personMatches(task: TaskView, person: PersonFilter, me: Id): boolean {
  if (person === "everyone") return true;
  return task.assignee_id === (person === "mine" ? me : person);
}

/** Longest chain of open prerequisites behind a task (0 when it waits for nothing). */
function dependencyDepths(prerequisites: ReadonlyMap<Id, readonly TaskView[]>): Map<Id, number> {
  const depths = new Map<Id, number>();
  const visit = (id: Id, path: ReadonlySet<Id>): number => {
    const known = depths.get(id);
    if (known !== undefined) return known;
    // Circles are refused when a link is made; this only keeps a bad row from looping.
    if (path.has(id)) return 0;
    const next = new Set(path).add(id);
    let depth = 0;
    for (const p of prerequisites.get(id) ?? []) depth = Math.max(depth, visit(p.id, next) + 1);
    depths.set(id, depth);
    return depth;
  };
  for (const id of prerequisites.keys()) visit(id, new Set());
  return depths;
}

/**
 * Order the tasks of one lane and row: ranked tasks first by rank, then the
 * rest by due date (none last), dependency depth and creation time; among the
 * unranked, a prerequisite never comes after a task that waits for it.
 */
function orderLane(items: readonly LaneTask[], depths: ReadonlyMap<Id, number>): LaneTask[] {
  const depthOf = (t: LaneTask) => depths.get(t.task.id) ?? 0;
  const ranked = items.filter((t) => t.task.rank !== null);
  const unranked = items.filter((t) => t.task.rank === null);
  ranked.sort((a, b) => (a.task.rank ?? 0) - (b.task.rank ?? 0) || a.task.created_at.localeCompare(b.task.created_at) || a.task.id.localeCompare(b.task.id));
  unranked.sort((a, b) => {
    const due = a.task.due_date === b.task.due_date ? 0 : a.task.due_date === null ? 1 : b.task.due_date === null ? -1 : a.task.due_date < b.task.due_date ? -1 : 1;
    return due || depthOf(a) - depthOf(b) || a.task.created_at.localeCompare(b.task.created_at) || a.task.id.localeCompare(b.task.id);
  });
  return [...ranked, ...prerequisitesFirst(unranked)];
}

/**
 * Keep the given order except that a task waits behind the prerequisites that
 * sit in the same list: the earliest task whose prerequisites are all placed
 * goes next.
 */
function prerequisitesFirst(sorted: readonly LaneTask[]): LaneTask[] {
  const inList = new Set(sorted.map((t) => t.task.id));
  const placed = new Set<Id>();
  const out: LaneTask[] = [];
  let rest = [...sorted];
  while (rest.length > 0) {
    const at = rest.findIndex((t) => t.waitsFor.every((p) => !inList.has(p.id) || placed.has(p.id)));
    // A circle (refused on entry) would leave nothing placeable: keep the order.
    const [next] = rest.splice(at === -1 ? 0 : at, 1);
    if (!next) break;
    placed.add(next.task.id);
    out.push(next);
  }
  return out;
}

function byDoneAt(a: LaneTask, b: LaneTask): number {
  return (b.task.done_at ?? "").localeCompare(a.task.done_at ?? "") || a.task.id.localeCompare(b.task.id);
}

export function lanesModel(input: LanesInput): LanesModel {
  const links = [...input.links];
  const live = [...input.tasks.values()].filter((t) => t.archived_at === null);

  // What each task waits for and what waits for it, over every live task.
  const prerequisites = new Map<Id, TaskView[]>();
  const neededFor = new Map<Id, number>();
  const noteCounts = new Map<Id, number>();
  for (const task of live) {
    const deps = taskDependencies({ type: "task", id: task.id }, links);
    const before: TaskView[] = [];
    for (const { other } of deps.waitsFor) {
      const row = other.type === "task" ? input.tasks.get(other.id) : undefined;
      if (row && row.archived_at === null && !before.includes(row)) before.push(row);
    }
    prerequisites.set(task.id, before);
    let notes = 0;
    for (const { other } of deps.related) if (other.type === "note" && input.notes.get(other.id)?.archived_at === null) notes += 1;
    noteCounts.set(task.id, notes);
  }
  for (const task of live) {
    if (task.status === "done") continue;
    for (const p of prerequisites.get(task.id) ?? []) neededFor.set(p.id, (neededFor.get(p.id) ?? 0) + 1);
  }
  const open = (list: readonly TaskView[]) => list.filter((p) => p.status !== "done");
  const depths = dependencyDepths(new Map([...prerequisites].map(([id, list]) => [id, open(list)])));

  const cutoff = doneCutoff(input.now);
  const toLaneTask = (task: TaskView): LaneTask => {
    const before = prerequisites.get(task.id) ?? [];
    return {
      task,
      stage: taskStage(task, countOpenPrerequisites(before)),
      waitsFor: open(before),
      neededFor: neededFor.get(task.id) ?? 0,
      notes: noteCounts.get(task.id) ?? 0,
    };
  };

  const everyTask = live.map(toLaneTask);
  const stages = new Map(everyTask.map((t) => [t.task.id, t.stage]));
  const wanted = everyTask.filter((t) => projectMatches(t.task.project_id, input.project) && personMatches(t.task, input.person, input.me));
  const readyNow = wanted.filter((t) => t.stage === "ready").length;
  const shown = input.readyOnly === true ? wanted.filter((t) => t.stage === "ready") : wanted;

  const projectOf = (t: TaskView): Id | null => (t.project_id !== null && input.projects.has(t.project_id) ? t.project_id : null);
  const rowSpecs: { key: string; project: Project | null; match: (t: TaskView) => boolean }[] = input.grouped
    ? [
        ...[...activeProjectList(input.projects), ...archivedProjectList(input.projects)].map((project) => ({
          key: project.id,
          project,
          match: (t: TaskView) => projectOf(t) === project.id,
        })),
        { key: "none", project: null, match: (t: TaskView) => projectOf(t) === null },
      ]
    : [{ key: "all", project: null, match: () => true }];

  const counts: Record<TaskStage, number> = { waiting: 0, ready: 0, doing: 0, done: 0 };
  let olderDone = 0;
  const rows: LaneRow[] = [];
  for (const spec of rowSpecs) {
    const inRow = shown.filter((t) => spec.match(t.task));
    if (input.grouped && inRow.length === 0) continue;
    const lanes = {} as Record<TaskStage, Lane>;
    for (const stage of STAGES) {
      const all = inRow.filter((t) => t.stage === stage);
      if (stage === "done") {
        const recent = all.filter((t) => input.showOlderDone || t.task.done_at === null || t.task.done_at >= cutoff);
        lanes.done = { stage, tasks: recent.sort(byDoneAt), older: all.length - recent.length };
      } else {
        lanes[stage] = { stage, tasks: orderLane(all, depths), older: 0 };
      }
      counts[stage] += lanes[stage].tasks.length;
    }
    olderDone += lanes.done.older;
    const members = live.filter(spec.match);
    rows.push({
      key: spec.key,
      project: spec.project,
      lanes,
      done: members.filter((t) => t.status === "done").length,
      total: members.length,
    });
  }
  return { rows, counts, olderDone, readyNow, stages };
}

/** The name of the address parameter that keeps the person filter. */
export const PERSON_PARAM = "person";

/** The name of the address parameter that switches rows off (group=off). */
export const GROUP_PARAM = "group";

/** The name of the address parameter for the "Ready now" filter (ready=now). */
export const READY_PARAM = "ready";

/** The person an address asks for: "mine", one of the other people, or everyone. */
export function parsePerson(value: string | null, users: ReadonlyMap<Id, User>, me: Id): PersonFilter {
  if (value === "mine" || value === me) return "mine";
  return value !== null && users.has(value) ? value : "everyone";
}

export type MoveKind = "up" | "down" | "top";

/** One rank to save, with the one to put back to undo it. */
export interface RankChange {
  id: Id;
  rank: number;
  previous: number | null;
}

/**
 * The ranks to save so a task moves up, down or to the top of the order shown
 * (a lane and row). Everything above the task's new place is given a rank
 * first, in order, so unranked neighbours cannot jump ahead of it. When two
 * ranks have worn too close together the whole order is renumbered. Empty
 * when the task cannot move that way.
 */
export function planMove(order: readonly Pick<TaskView, "id" | "rank">[], id: Id, how: MoveKind): RankChange[] {
  const from = order.findIndex((t) => t.id === id);
  const to = how === "top" ? 0 : how === "up" ? from - 1 : from + 1;
  const moved = order[from];
  if (from < 0 || !moved || to < 0 || to >= order.length || to === from) return [];
  return planPlacement(
    order.filter((t) => t.id !== id),
    moved,
    to,
  );
}

/**
 * The ranks to save so `moved` sits at index `to` among `others` (the order
 * shown, without `moved`). Same rules as planMove: everything above the new
 * place is ranked first, and the whole order is renumbered when two ranks
 * would end up too close together.
 */
export function planPlacement(others: readonly Pick<TaskView, "id" | "rank">[], moved: Pick<TaskView, "id" | "rank">, to: number): RankChange[] {
  const original = new Map([...others, moved].map((t) => [t.id, t.rank]));
  const next = [...others];
  next.splice(to, 0, moved);

  const change = (taskId: Id, rank: number): RankChange => ({ id: taskId, rank, previous: original.get(taskId) ?? null });
  const changes: RankChange[] = [];
  let before: number | null = null;
  for (const t of next.slice(0, to)) {
    let rank = t.rank;
    if (rank === null) {
      rank = rankBetween(before, null);
      changes.push(change(t.id, rank));
    }
    before = rank;
  }
  const after = next[to + 1]?.rank ?? null;
  const rank = rankBetween(before, after);
  if (needsRenormalise([before, rank, after].filter((r) => r !== null))) {
    return next.flatMap((t, i) => ((i + 1) * RANK_STEP === t.rank ? [] : [change(t.id, (i + 1) * RANK_STEP)]));
  }
  changes.push(change(moved.id, rank));
  return changes;
}

/** How many live tasks each note is linked to (plain connections and dependencies alike). */
export function linkedTaskCounts(links: Iterable<Link>, tasks: ReadonlyMap<Id, TaskView>): Map<Id, number> {
  const counts = new Map<Id, number>();
  for (const link of links) {
    const ends = linkEnds(link);
    const note = ends.find((e) => e.type === "note");
    const task = ends.find((e) => e.type === "task");
    if (!note || !task || tasks.get(task.id)?.archived_at !== null) continue;
    counts.set(note.id, (counts.get(note.id) ?? 0) + 1);
  }
  return counts;
}