// The Sequence view (docs/board-redesign.md section 2.6): dependencies as
// steps, per project. A vertical list of steps on a phone, a left-to-right
// diagram with arrows on a wide screen. Person and project filters are kept in
// the address under the same names as on Lanes.

import { useEffect, useMemo, useState, type MouseEvent, type ReactNode } from "react";
import type { Id } from "../../shared/types";
import { TaskIcon } from "../components/icons";
import { EmptyState } from "../components/ui";
import { useIsPhone, useStoredState } from "../hooks";
import { FilterButton, filtersOn, useLaneFilters } from "../lanes/LaneFilters";
import { VIEW_PARAM } from "../lib/boardView";
import { PERSON_PARAM } from "../lib/lanes";
import { dependencyEdges, sequenceModel } from "../lib/sequence";
import { followLink, setParam, setProjectFilter } from "../router";
import { usePlanner } from "../store";
import { IndependentGroup, INDEPENDENT_OPEN_LIMIT, ProjectSection, groupContext } from "./parts";
import { SequenceFilterSheet, SequenceFilters } from "./SequenceFilters";
import { SequenceDiagram } from "./SequenceDiagram";
import { SequenceList } from "./SequenceList";
import "./sequence.css";

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === "string");
}

/** True while a dialog (the item panel on a phone, a sheet) covers the page. */
function dialogOpen(): boolean {
  return document.querySelector('[role="dialog"][aria-modal="true"]') !== null;
}

export function SequenceView({ switcher }: { switcher: ReactNode }) {
  const phone = useIsPhone();
  const me = usePlanner((s) => s.me);
  const tasks = usePlanner((s) => s.tasks);
  const links = usePlanner((s) => s.links);
  const projects = usePlanner((s) => s.projects);
  const filters = useLaneFilters();
  const [selected, setSelected] = useState<Id | null>(null);
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [folded, setFolded] = useStoredState<string[]>("planner.sequence.collapsed", [], isStringList);
  /** Independent groups the person opened or closed, against the default (open up to five) */
  const [independent, setIndependent] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [filterOpen, setFilterOpen] = useState(false);

  const model = useMemo(
    () => sequenceModel({ tasks, links: links.values(), projects, me: me.id, person: filters.person, project: filters.project, expanded }),
    [tasks, links, projects, me.id, filters.person, filters.project, expanded],
  );
  const anyDependency = useMemo(() => dependencyEdges(tasks, links.values()).length > 0, [tasks, links]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !dialogOpen()) setSelected(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const toggleChain = (id: string) => {
    const next = new Set(expanded);
    if (!next.delete(id)) next.add(id);
    setExpanded(next);
  };
  const toggleProject = (key: string) => setFolded(folded.includes(key) ? folded.filter((k) => k !== key) : [...folded, key]);
  const clearFilters = () => {
    setParam(PERSON_PARAM, null);
    setProjectFilter("all");
  };
  const clearOnBackground = (e: MouseEvent) => {
    if (e.target instanceof Element && !e.target.closest(".seq-card, button, a, select, input")) setSelected(null);
  };

  let body: ReactNode;
  if (!anyDependency) {
    body = (
      <div className="seq-empty">
        <EmptyState
          icon={<TaskIcon size={28} />}
          title="No dependencies yet"
          actions={
            <a className="button" href="/board?view=map" onClick={(e) => followLink(e, () => setParam(VIEW_PARAM, "map"))}>
              Open the Map
            </a>
          }
        >
          Link tasks to see the order they follow. Open a task and use Link to… in its Linked section, or join two tasks on the Map.
        </EmptyState>
      </div>
    );
  } else if (model.length === 0) {
    body = (
      <div className="seq-empty">
        <EmptyState
          icon={<TaskIcon size={28} />}
          title="Nothing to show"
          actions={
            <button type="button" className="button" onClick={clearFilters}>
              Clear the filters
            </button>
          }
        >
          No tasks match the person and project you chose.
        </EmptyState>
      </div>
    );
  } else {
    body = (
      <div className="seq-body" onClick={clearOnBackground}>
        {model.map((sequence) => {
          const { group } = sequence;
          const ctx = groupContext(group, selected, expanded, setSelected, toggleChain);
          const key = `${sequence.key}:independent`;
          const open = independent.get(key) ?? group.independent.length <= INDEPENDENT_OPEN_LIMIT;
          return (
            <ProjectSection key={sequence.key} sequence={sequence} collapsed={folded.includes(sequence.key)} onToggle={() => toggleProject(sequence.key)}>
              <IndependentGroup
                tasks={group.independent}
                open={open}
                onToggle={() => setIndependent(new Map(independent).set(key, !open))}
                ctx={ctx}
              />
              {phone ? <SequenceList sequence={sequence} ctx={ctx} /> : <SequenceDiagram sequence={sequence} ctx={ctx} />}
            </ProjectSection>
          );
        })}
      </div>
    );
  }

  return (
    <div className="seq-view">
      <div className="lanes-bar">
        {switcher}
        {!phone && <SequenceFilters person={filters.person} project={filters.project} />}
        {phone && (
          <div className="lanes-tools">
            <FilterButton on={filtersOn(filters)} onClick={() => setFilterOpen(true)} />
          </div>
        )}
      </div>
      {body}
      {filterOpen && phone && <SequenceFilterSheet person={filters.person} project={filters.project} onClose={() => setFilterOpen(false)} />}
    </div>
  );
}
