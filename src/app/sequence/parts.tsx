// Pieces the phone list and the wide diagram share: a project's heading, the
// Independent group, and the way a node becomes a card.

import type { CSSProperties, ReactNode } from "react";
import type { Id, TaskView } from "../../shared/types";
import { ChevronRightIcon } from "../components/icons";
import type { SequenceGroup, SequenceNode, SequenceProject } from "../lib/sequence";
import { groupFocus, nodeFocus, type GroupFocus } from "./focus";
import { SequenceCard } from "./SequenceCard";

/** More Independent tasks than this start folded away. */
export const INDEPENDENT_OPEN_LIMIT = 5;

export interface GroupContext {
  focus: GroupFocus;
  /** Select a task (or clear with null) */
  onSelect: (id: Id | null) => void;
  /** Open a folded chain, or fold an open one, by chain id */
  onToggleChain: (chainId: string) => void;
  /** The first task of each open chain, and the chain's id */
  folds: ReadonlyMap<Id, string>;
}

export function groupContext(
  group: SequenceGroup,
  selected: Id | null,
  expanded: ReadonlySet<string>,
  onSelect: (id: Id | null) => void,
  onToggleChain: (chainId: string) => void,
): GroupContext {
  const folds = new Map<Id, string>();
  for (const chain of group.chains) {
    const first = chain.tasks[0];
    if (first && expanded.has(chain.id)) folds.set(first.id, chain.id);
  }
  return { focus: groupFocus(group, selected), onSelect, onToggleChain, folds };
}

export function renderCard(node: SequenceNode, ctx: GroupContext, style?: CSSProperties): ReactNode {
  const { state, number } = nodeFocus(node, ctx.focus);
  const first = node.tasks[0];
  const chainId = node.kind === "task" && first ? ctx.folds.get(first.id) : undefined;
  return (
    <SequenceCard
      key={node.id}
      node={node}
      state={state}
      number={number}
      onSelect={ctx.onSelect}
      onUnfold={ctx.onToggleChain}
      onFold={chainId === undefined ? null : () => ctx.onToggleChain(chainId)}
      {...(style && { style })}
    />
  );
}

/** One project: a heading that folds its content away, then the content. */
export function ProjectSection({
  sequence,
  collapsed,
  onToggle,
  children,
}: {
  sequence: SequenceProject;
  collapsed: boolean;
  onToggle: () => void;
  children: ReactNode;
}) {
  const { project } = sequence;
  return (
    <section className="seq-project" data-project={sequence.key} aria-label={project?.name ?? "No project"}>
      <h2 className="row-heading seq-sticky">
        <button type="button" className="row-heading-button" aria-expanded={!collapsed} onClick={onToggle}>
          <ChevronRightIcon size={16} className={`row-heading-chevron${collapsed ? "" : " row-heading-chevron--open"}`} />
          <span
            className={`list-group-swatch${project ? "" : " list-group-swatch--none"}`}
            style={project ? { background: project.colour_hex } : undefined}
            aria-hidden="true"
          />
          <span className="row-heading-text">
            <span className="row-heading-name">{project?.name ?? "No project"}</span>
            <span className="row-heading-sub">
              {sequence.done} of {sequence.total} done{project !== null && project.archived_at !== null && " · archived"}
            </span>
          </span>
        </button>
      </h2>
      {!collapsed && children}
    </section>
  );
}

/** Open tasks nothing depends on and that depend on nothing: a compact group before the steps. */
export function IndependentGroup({
  tasks,
  open,
  onToggle,
  ctx,
}: {
  tasks: readonly TaskView[];
  open: boolean;
  onToggle: () => void;
  ctx: GroupContext;
}) {
  if (tasks.length === 0) return null;
  return (
    <div className="seq-independent seq-sticky" data-independent>
      <h3 className="seq-group-heading">
        <button type="button" className="row-heading-button" aria-expanded={open} onClick={onToggle}>
          <ChevronRightIcon size={16} className={`row-heading-chevron${open ? " row-heading-chevron--open" : ""}`} />
          <span className="row-heading-text">
            <span className="row-heading-name">Independent</span>
            <span className="row-heading-sub">Nothing waits for these, and they wait for nothing</span>
          </span>
          <span className="count" aria-label={`${tasks.length} tasks`}>
            {tasks.length}
          </span>
        </button>
      </h3>
      {open && (
        <ul className="lane-list seq-independent-list">
          {tasks.map((task) => renderCard({ id: task.id, kind: "task", tasks: [task] }, ctx))}
        </ul>
      )}
    </div>
  );
}
