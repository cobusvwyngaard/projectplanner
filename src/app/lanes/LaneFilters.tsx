// The Lanes filters: person, project and "Group by project", all kept in the
// address. They sit in the slim header on a wide screen and in a bottom sheet
// (opened by one Filter button) on a phone.

import { useMemo } from "react";
import { CloseIcon, FilterIcon, ProjectsIcon } from "../components/icons";
import { useModalFocus } from "../hooks";
import { GROUP_PARAM, PERSON_PARAM, READY_PARAM, parsePerson, type PersonFilter } from "../lib/lanes";
import { PROJECT_PARAM, parseProjectFilter, type ProjectFilter } from "../lib/projects";
import { ProjectFilterSelect } from "../projects/selects";
import { setParam, setProjectFilter, useLocation } from "../router";
import { usePlanner } from "../store";

export interface LaneFilterState {
  person: PersonFilter;
  project: ProjectFilter;
  grouped: boolean;
  /** "Ready now": only the tasks that can be started */
  ready: boolean;
}

/** The filters as the address holds them. */
export function useLaneFilters(): LaneFilterState {
  const me = usePlanner((s) => s.me);
  const users = usePlanner((s) => s.users);
  const projects = usePlanner((s) => s.projects);
  const { search } = useLocation();
  return {
    person: parsePerson(search.get(PERSON_PARAM), users, me.id),
    project: parseProjectFilter(search.get(PROJECT_PARAM), projects),
    grouped: search.get(GROUP_PARAM) !== "off",
    ready: search.get(READY_PARAM) === "now",
  };
}

/** True when a filter narrows the board (grouping only arranges it). */
export function filtersOn(filters: LaneFilterState): boolean {
  return filters.person !== "everyone" || filters.project !== "all";
}

export function LaneFilters({ filters, readyNow }: { filters: LaneFilterState; readyNow?: number }) {
  const me = usePlanner((s) => s.me);
  const users = usePlanner((s) => s.users);
  const others = useMemo(() => [...users.values()].filter((u) => u.id !== me.id), [users, me.id]);
  return (
    <div className="lane-filters">
      <label className="inline-label">
        <span>Person</span>
        <select
          className="input select"
          aria-label="Person"
          value={filters.person}
          onChange={(e) => setParam(PERSON_PARAM, e.target.value === "everyone" ? null : e.target.value)}
        >
          <option value="everyone">Everyone</option>
          <option value="mine">Mine</option>
          {others.map((u) => (
            <option key={u.id} value={u.id}>
              {u.display_name}
            </option>
          ))}
        </select>
      </label>
      <ProjectFilterSelect value={filters.project} onChange={setProjectFilter} />
      {readyNow !== undefined && (
        <button type="button" className="chip-toggle" aria-pressed={filters.ready} onClick={() => setParam(READY_PARAM, filters.ready ? null : "now")}>
          Ready now <span className="count">{readyNow}</span>
        </button>
      )}
      <label className="check-row lane-group-toggle" title="Group by project">
        <input type="checkbox" checked={filters.grouped} onChange={(e) => setParam(GROUP_PARAM, e.target.checked ? null : "off")} />
        <ProjectsIcon size={18} />
        <span className="lane-group-text">Group by project</span>
      </label>
    </div>
  );
}

/** The phone's Filter button, with a dot while a filter is on. */
export function FilterButton({ on, onClick }: { on: boolean; onClick: () => void }) {
  return (
    <button type="button" className="button button--quiet lane-tool" aria-haspopup="dialog" aria-label={on ? "Filter (on)" : "Filter"} onClick={onClick}>
      <FilterIcon size={18} />
      <span className="lane-tool-label" aria-hidden="true">Filter</span>
      {on && <span className="lane-tool-dot" aria-hidden="true" />}
    </button>
  );
}

export function FilterSheet({ filters, readyNow, onClose }: { filters: LaneFilterState; readyNow: number; onClose: () => void }) {
  const ref = useModalFocus(onClose);
  return (
    <div className="modal-backdrop sheet-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} tabIndex={-1} className="modal lane-sheet" role="dialog" aria-modal="true" aria-label="Filter the board">
        <header className="modal-head">
          <h2>Filter</h2>
          <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
            <CloseIcon />
          </button>
        </header>
        <LaneFilters filters={filters} readyNow={readyNow} />
        <div className="button-row lane-sheet-actions">
          <button type="button" className="button button--primary button--large" onClick={onClose}>
            Show the board
          </button>
        </div>
      </div>
    </div>
  );
}
