// The Sequence view as data (docs/board-redesign.md section 2.6): per project,
// the open tasks that depend on nothing and nothing depends on ("Independent"),
// and the rest in steps. A task's step is the longest path to it from a task
// with no prerequisite, so work reads in order. Pure, so it is unit tested; the
// view only draws it. No graph library: a few dozen tasks need nothing more.

import type { Id, Link, Project, TaskView } from "../../shared/types";
import { linkEnds, linkRelation } from "./dependencies";
import { activeProjectList, archivedProjectList, projectMatches, type ProjectFilter } from "./projects";
import type { PersonFilter } from "./lanes";

/** A straight run of at least this many tasks can fold into one "chain of N" node. */
export const MIN_CHAIN = 4;

/** One dependency between two tasks: `before` must be done first. */
export interface TaskEdge {
  before: Id;
  after: Id;
}

/** A task, or a folded chain of tasks in a straight line (in order, first to last). */
export interface SequenceNode {
  /** The task id, or "chain:" and the id of the chain's first task */
  id: string;
  kind: "task" | "chain";
  tasks: TaskView[];
}

export interface SequenceStep {
  /** From 1 */
  number: number;
  nodes: SequenceNode[];
}

/** An arrow between two nodes; `long` when it skips one or more steps. */
export interface SequenceEdge {
  from: string;
  to: string;
  fromStep: number;
  toStep: number;
  long: boolean;
}

export interface SequenceGroup {
  /** Open tasks with no dependency in either direction, in the usual order */
  independent: TaskView[];
  steps: SequenceStep[];
  /** Between nodes of the steps, once, and only forward */
  edges: SequenceEdge[];
  /** Every straight run of MIN_CHAIN or more tasks, folded or not, so a folded one can be opened and an open one folded again */
  chains: SequenceNode[];
  /** The same dependencies between single tasks, for chain focus */
  taskEdges: TaskEdge[];
  /** The step of each task when no chain is folded (what the chain numbers follow) */
  taskSteps: ReadonlyMap<Id, number>;
  /** The tasks of the group by id */
  tasks: ReadonlyMap<Id, TaskView>;
}

export interface SequenceProject {
  /** The project id, or "none" for tasks in no project */
  key: string;
  project: Project | null;
  group: SequenceGroup;
  /** Tasks of the project that are done, and all its live tasks (any person) */
  done: number;
  total: number;
}

/** Ranked tasks first by rank, then the rest by due date (none last), creation time and id. */
export function compareTasks(a: TaskView, b: TaskView): number {
  if (a.rank !== null || b.rank !== null) {
    if (a.rank === null) return 1;
    if (b.rank === null) return -1;
    if (a.rank !== b.rank) return a.rank - b.rank;
  }
  if (a.due_date !== b.due_date) {
    if (a.due_date === null) return 1;
    if (b.due_date === null) return -1;
    return a.due_date < b.due_date ? -1 : 1;
  }
  return a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);
}

/** The dependencies between the given live tasks, each once (a circle can not be made, but is tolerated). */
export function dependencyEdges(tasks: ReadonlyMap<Id, TaskView>, links: Iterable<Link>): TaskEdge[] {
  const seen = new Set<string>();
  const edges: TaskEdge[] = [];
  for (const link of links) {
    if (link.archived_at !== null) continue;
    const rel = linkRelation(link);
    if (rel === "related") continue;
    const [a, b] = linkEnds(link);
    if (a.type !== "task" || b.type !== "task") continue;
    const before = rel.before.id;
    const after = rel.after.id;
    const key = `${before}>${after}`;
    if (before === after || seen.has(key) || !tasks.has(before) || !tasks.has(after)) continue;
    seen.add(key);
    edges.push({ before, after });
  }
  return edges;
}

/**
 * Longest-path layering (Kahn's algorithm): a node with nothing in front of it
 * is step 1, any other is one past its latest prerequisite. Nodes left over by a
 * circle (which the server refuses) go in one last step so nothing hangs.
 */
function layer(ids: readonly string[], edges: readonly (readonly [string, string])[]): Map<string, number> {
  const next = new Map<string, string[]>();
  const waiting = new Map<string, number>(ids.map((id) => [id, 0]));
  for (const [from, to] of edges) {
    next.set(from, [...(next.get(from) ?? []), to]);
    waiting.set(to, (waiting.get(to) ?? 0) + 1);
  }
  const step = new Map<string, number>();
  const queue = ids.filter((id) => waiting.get(id) === 0);
  for (const id of queue) step.set(id, 1);
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i];
    if (id === undefined) break;
    const here = step.get(id) ?? 1;
    for (const to of next.get(id) ?? []) {
      step.set(to, Math.max(step.get(to) ?? 1, here + 1));
      const left = (waiting.get(to) ?? 1) - 1;
      waiting.set(to, left);
      if (left === 0) queue.push(to);
    }
  }
  const last = Math.max(0, ...step.values()) + 1;
  for (const id of ids) if (!step.has(id)) step.set(id, last);
  return step;
}

/** Straight runs of MIN_CHAIN or more tasks: each but the last has one successor, each but the first one predecessor. */
function straightRuns(order: readonly Id[], edges: readonly TaskEdge[]): Id[][] {
  const after = new Map<Id, Id[]>();
  const before = new Map<Id, Id[]>();
  for (const e of edges) {
    after.set(e.before, [...(after.get(e.before) ?? []), e.after]);
    before.set(e.after, [...(before.get(e.after) ?? []), e.before]);
  }
  const onlyAfter = (id: Id): Id | null => {
    const list = after.get(id);
    const only = list?.length === 1 ? list[0] : undefined;
    return only !== undefined && before.get(only)?.length === 1 ? only : null;
  };
  const joined = new Set(order.filter((id) => onlyAfter(id) !== null).map((id) => onlyAfter(id)));
  const used = new Set<Id>();
  const runs: Id[][] = [];
  for (const start of order) {
    // A run begins where nothing joins into the task in a straight line.
    if (onlyAfter(start) === null || joined.has(start) || used.has(start)) continue;
    const run = [start];
    used.add(start);
    for (let at = onlyAfter(start); at !== null && !used.has(at); at = onlyAfter(at)) {
      run.push(at);
      used.add(at);
    }
    if (run.length >= MIN_CHAIN) runs.push(run);
  }
  return runs;
}

/**
 * The Sequence of one set of tasks (one project, already filtered). `expanded`
 * holds the ids ("chain:" and the first task) of chains that stay open.
 */
export function sequenceGroup(
  taskList: readonly TaskView[],
  links: Iterable<Link>,
  expanded: ReadonlySet<string> = new Set(),
  /** Every task the group can depend on, also in other projects or hidden by a filter; defaults to the group */
  known: ReadonlyMap<Id, TaskView> = new Map(taskList.map((t) => [t.id, t])),
): SequenceGroup {
  const tasks = new Map(taskList.filter((t) => t.archived_at === null).map((t) => [t.id, t]));
  const everyEdge = dependencyEdges(new Map([...known].filter(([, t]) => t.archived_at === null)), links);
  // A task whose partner is out of sight still has a place in the steps (as an unconnected card), not in Independent.
  const linked = new Set(everyEdge.flatMap((e) => [e.before, e.after]));
  const taskEdges = everyEdge.filter((e) => tasks.has(e.before) && tasks.has(e.after));
  const ordered = [...tasks.values()].sort(compareTasks);
  const independent = ordered.filter((t) => t.status === "open" && !linked.has(t.id));
  const inSteps = ordered.filter((t) => linked.has(t.id));
  const ids = inSteps.map((t) => t.id);

  const taskSteps = layer(ids, taskEdges.map((e) => [e.before, e.after]));

  // Fold the straight runs that are not expanded into one node each.
  const nodes: SequenceNode[] = [];
  const nodeOf = new Map<Id, string>();
  const folded = new Set<Id>();
  const chains: SequenceNode[] = [];
  for (const run of straightRuns(ids, taskEdges)) {
    const first = run[0];
    if (first === undefined) continue;
    const node: SequenceNode = { id: `chain:${first}`, kind: "chain", tasks: run.flatMap((id) => tasks.get(id) ?? []) };
    chains.push(node);
    if (expanded.has(node.id)) continue;
    nodes.push(node);
    for (const id of run) {
      folded.add(id);
      nodeOf.set(id, node.id);
    }
  }
  for (const t of inSteps) {
    if (folded.has(t.id)) continue;
    nodes.push({ id: t.id, kind: "task", tasks: [t] });
    nodeOf.set(t.id, t.id);
  }

  const seen = new Set<string>();
  const nodeEdges: (readonly [string, string])[] = [];
  for (const e of taskEdges) {
    const from = nodeOf.get(e.before);
    const to = nodeOf.get(e.after);
    if (from === undefined || to === undefined || from === to || seen.has(`${from}>${to}`)) continue;
    seen.add(`${from}>${to}`);
    nodeEdges.push([from, to]);
  }
  const nodeSteps = layer(nodes.map((n) => n.id), nodeEdges);

  const byStep = new Map<number, SequenceNode[]>();
  for (const n of nodes) {
    const at = nodeSteps.get(n.id) ?? 1;
    byStep.set(at, [...(byStep.get(at) ?? []), n]);
  }
  const lead = (n: SequenceNode): TaskView | undefined => n.tasks[0];
  const steps = [...byStep.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([, list], i) => ({
      number: i + 1,
      nodes: list.sort((a, b) => {
        const x = lead(a);
        const y = lead(b);
        return x && y ? compareTasks(x, y) : 0;
      }),
    }));
  // Steps are numbered without gaps; every node's step is its place in this list.
  const numberOf = new Map<string, number>(steps.flatMap((s) => s.nodes.map((n): [string, number] => [n.id, s.number])));
  const edges = nodeEdges.flatMap(([from, to]): SequenceEdge[] => {
    const fromStep = numberOf.get(from) ?? 0;
    const toStep = numberOf.get(to) ?? 0;
    // A circle's leftover edges point backwards or sideways: they are not drawn.
    return toStep > fromStep ? [{ from, to, fromStep, toStep, long: toStep - fromStep > 1 }] : [];
  });

  return { independent, steps, edges, chains, taskEdges, taskSteps, tasks };
}

export interface SequenceChain {
  /** What the task waits for, all the way back */
  upstream: ReadonlySet<Id>;
  /** What waits for the task, all the way forward */
  downstream: ReadonlySet<Id>;
  /** The order of the whole chain, the task included, from 1 */
  numbers: ReadonlyMap<Id, number>;
}

function reach(from: Id, edges: readonly TaskEdge[], forward: boolean): Set<Id> {
  const found = new Set<Id>();
  const todo = [from];
  for (let id = todo.pop(); id !== undefined; id = todo.pop()) {
    for (const e of edges) {
      const [here, there] = forward ? [e.before, e.after] : [e.after, e.before];
      if (here === id && there !== from && !found.has(there)) {
        found.add(there);
        todo.push(there);
      }
    }
  }
  return found;
}

/** The chain through a task, or null when it has no dependency (or is not in the group). */
export function selectionChain(group: SequenceGroup, selected: Id): SequenceChain | null {
  if (!group.taskEdges.some((e) => e.before === selected || e.after === selected)) return null;
  const upstream = reach(selected, group.taskEdges, false);
  const downstream = reach(selected, group.taskEdges, true);
  const members = [...upstream, selected, ...downstream].flatMap((id) => group.tasks.get(id) ?? []);
  members.sort((a, b) => (group.taskSteps.get(a.id) ?? 0) - (group.taskSteps.get(b.id) ?? 0) || compareTasks(a, b));
  return { upstream, downstream, numbers: new Map(members.map((t, i) => [t.id, i + 1])) };
}

/** The arrows of a chain as "from>to" node ids: those between two of its tasks, the selected one included. */
export function chainEdgeKeys(group: SequenceGroup, selected: Id, chain: SequenceChain): Set<string> {
  const inChain = (id: Id) => id === selected || chain.upstream.has(id) || chain.downstream.has(id);
  const nodeOf = new Map(group.steps.flatMap((s) => s.nodes.flatMap((n) => n.tasks.map((t): [Id, string] => [t.id, n.id]))));
  const keys = new Set<string>();
  for (const e of group.taskEdges) {
    const from = nodeOf.get(e.before);
    const to = nodeOf.get(e.after);
    if (from !== undefined && to !== undefined && from !== to && inChain(e.before) && inChain(e.after)) keys.add(`${from}>${to}`);
  }
  return keys;
}

export interface SequenceInput {
  tasks: ReadonlyMap<Id, TaskView>;
  links: Iterable<Link>;
  projects: ReadonlyMap<Id, Project>;
  /** The signed-in person, for the "mine" filter */
  me: Id;
  person: PersonFilter;
  project: ProjectFilter;
  expanded: ReadonlySet<string>;
}

/** One sequence per project (a "No project" one last) that has something to show. */
export function sequenceModel(input: SequenceInput): SequenceProject[] {
  const links = [...input.links];
  const live = [...input.tasks.values()].filter((t) => t.archived_at === null);
  const projectOf = (t: TaskView): Id | null => (t.project_id !== null && input.projects.has(t.project_id) ? t.project_id : null);
  const wanted = input.person === "everyone" ? null : input.person === "mine" ? input.me : input.person;
  const specs: { key: string; project: Project | null }[] = [
    ...[...activeProjectList(input.projects), ...archivedProjectList(input.projects)].map((project) => ({ key: project.id, project })),
    { key: "none", project: null },
  ];
  const out: SequenceProject[] = [];
  for (const spec of specs) {
    const members = live.filter((t) => (projectOf(t) ?? "none") === spec.key);
    const shown = members.filter((t) => projectMatches(t.project_id, input.project) && (wanted === null || t.assignee_id === wanted));
    const group = sequenceGroup(shown, links, input.expanded, input.tasks);
    if (group.independent.length === 0 && group.steps.length === 0) continue;
    out.push({ key: spec.key, project: spec.project, group, done: members.filter((t) => t.status === "done").length, total: members.length });
  }
  return out;
}
