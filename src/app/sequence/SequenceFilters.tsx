// The Sequence filters: person and project, kept in the address under the same
// names as on Lanes, so switching view keeps them. A bottom sheet on a phone.
// (Grouping is not offered: the Sequence is always one diagram per project.)

import { useMemo } from "react";
import { CloseIcon } from "../components/icons";
import { useModalFocus } from "../hooks";
import { PERSON_PARAM, type PersonFilter } from "../lib/lanes";
import type { ProjectFilter } from "../lib/projects";
import { ProjectFilterSelect } from "../projects/selects";
import { setParam, setProjectFilter } from "../router";
import { usePlanner } from "../store";

export function SequenceFilters({ person, project }: { person: PersonFilter; project: ProjectFilter }) {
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
          value={person}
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
      <ProjectFilterSelect value={project} onChange={setProjectFilter} />
    </div>
  );
}

export function SequenceFilterSheet({ person, project, onClose }: { person: PersonFilter; project: ProjectFilter; onClose: () => void }) {
  const ref = useModalFocus(onClose);
  return (
    <div className="modal-backdrop sheet-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={ref} tabIndex={-1} className="modal lane-sheet" role="dialog" aria-modal="true" aria-label="Filter the sequence">
        <header className="modal-head">
          <h2>Filter</h2>
          <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
            <CloseIcon />
          </button>
        </header>
        <SequenceFilters person={person} project={project} />
        <div className="button-row lane-sheet-actions">
          <button type="button" className="button button--primary button--large" onClick={onClose}>
            Show the sequence
          </button>
        </div>
      </div>
    </div>
  );
}
