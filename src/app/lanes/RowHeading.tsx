// The heading of a project row inside a lane: its colour, name, how far the
// project is, and a button that folds the row away. data-row marks the row for
// a drag layer.

import { ChevronRightIcon } from "../components/icons";
import type { LaneRow } from "../lib/lanes";

export function RowHeading({
  row,
  shown,
  collapsed,
  onToggle,
}: {
  row: LaneRow;
  /** Cards of this row in this lane */
  shown: number;
  collapsed: boolean;
  onToggle: () => void;
}) {
  const name = row.project?.name ?? "No project";
  return (
    <h3 className="row-heading">
      <button type="button" className="row-heading-button" aria-expanded={!collapsed} onClick={onToggle}>
        <ChevronRightIcon size={16} className={`row-heading-chevron${collapsed ? "" : " row-heading-chevron--open"}`} />
        <span
          className={`list-group-swatch${row.project ? "" : " list-group-swatch--none"}`}
          style={row.project ? { background: row.project.colour_hex } : undefined}
          aria-hidden="true"
        />
        <span className="row-heading-text">
          <span className="row-heading-name">{name}</span>
          <span className="row-heading-sub">
            {row.done} of {row.total} done{row.project !== null && row.project.archived_at !== null && " · archived"}
          </span>
        </span>
        <span className="count" aria-label={`${shown} here`}>
          {shown}
        </span>
      </button>
    </h3>
  );
}
