// One lane: its heading, then the tasks of each row (project) that has any in
// this lane. data-lane marks the lane and data-row each list of cards, for a
// drag layer.

import type { TaskStage } from "../../shared/stage";
import type { LaneRow } from "../lib/lanes";
import { LaneCard } from "./LaneCard";
import { RowHeading } from "./RowHeading";
import { STAGE_INFO } from "./stages";

export function Lane({
  stage,
  rows,
  grouped,
  phone,
  active,
  count,
  collapsed,
  onToggleRow,
  olderDone,
  showOlder,
  onToggleOlder,
}: {
  stage: TaskStage;
  rows: readonly LaneRow[];
  grouped: boolean;
  /** On a phone the tab strip names the lane, so its own heading is for screen readers only */
  phone: boolean;
  /** The lane in view on a phone; the others cannot be reached until it is swiped away */
  active: boolean;
  count: number;
  collapsed: ReadonlySet<string>;
  onToggleRow: (key: string) => void;
  /** Done tasks older than the window, not shown */
  olderDone: number;
  showOlder: boolean;
  onToggleOlder: () => void;
}) {
  const { label, Icon, empty } = STAGE_INFO[stage];
  const headingId = `lane-heading-${stage}`;
  return (
    <section
      className={`lane lane--${stage}`}
      id={`lane-${stage}`}
      data-lane={stage}
      aria-labelledby={headingId}
      {...(phone && !active && { inert: true })}
    >
      <header className={`lane-head${phone ? " visually-hidden" : ""}`}>
        <Icon size={18} />
        <h2 id={headingId}>{label}</h2>
        <span className="count">{count}</span>
      </header>
      <div className="lane-body">
        {count === 0 && <p className="lane-empty">{empty}</p>}
        {rows.map((row) => {
          const tasks = row.lanes[stage].tasks;
          if (tasks.length === 0) return null;
          const folded = grouped && collapsed.has(row.key);
          const order = tasks.map((t) => t.task);
          return (
            <div className="lane-row" key={row.key}>
              {grouped && <RowHeading row={row} shown={tasks.length} collapsed={folded} onToggle={() => onToggleRow(row.key)} />}
              {!folded && (
                <ul className="lane-list" data-row={row.key}>
                  {tasks.map((item) => (
                    <LaneCard key={item.task.id} item={item} order={order} showProject={!grouped} />
                  ))}
                </ul>
              )}
            </div>
          );
        })}
        {stage === "done" && (olderDone > 0 || showOlder) && (
          <button type="button" className="button button--quiet lane-older" onClick={onToggleOlder}>
            {showOlder ? "Hide older done tasks" : `Show older done tasks (${olderDone})`}
          </button>
        )}
      </div>
    </section>
  );
}
