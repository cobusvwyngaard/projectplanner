// One lane: its heading, then the tasks of each row (project) that has any in
// this lane. data-lane marks the lane and data-row each list of cards, for a
// drag layer.

import type { ComponentProps, ReactNode } from "react";
import type { TaskStage } from "../../shared/stage";
import type { LaneRow } from "../lib/lanes";
import { cardFocus, type LaneFocus } from "./focus";
import { LaneCard, type CardHandlers } from "./LaneCard";
import { RowHeading } from "./RowHeading";
import { STAGE_INFO } from "./stages";
import type { DragView } from "./useCardDrag";

const tasksText = (n: number) => (n === 1 ? "1 task" : `${n} tasks`);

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
  drag,
  focus,
  readyOnly,
  onShowAll,
  onOpen,
  onShowChain,
  onPointerDown,
  onKeyDown,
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
  /** The card being dragged, or null */
  drag: DragView | null;
  /** The selected task and its chain */
  focus: LaneFocus;
  /** "Ready now" is on: only the Ready lane shows tasks */
  readyOnly: boolean;
  onShowAll: () => void;
  onOpen: ComponentProps<typeof LaneCard>["onOpen"];
  onShowChain: ComponentProps<typeof LaneCard>["onShowChain"];
  onPointerDown: CardHandlers["onPointerDown"];
  onKeyDown: CardHandlers["onKeyDown"];
}) {
  const { label, Icon, empty } = STAGE_INFO[stage];
  const over = drag !== null && drag.stage === stage;
  const gap = over && drag.placeholder;
  return (
    <section
      className={`lane lane--${stage}${over ? (drag.refused ? " lane--refuse" : " lane--drop") : ""}`}
      id={`lane-${stage}`}
      data-lane={stage}
      aria-label={`${label}, ${tasksText(count)}`}
      {...(phone && !active && { inert: true })}
    >
      <header className={`lane-head${phone ? " visually-hidden" : ""}`}>
        <Icon size={18} />
        <h2>{label}</h2>
        <span className="count">{count}</span>
      </header>
      <div className="lane-body">
        {over && drag.hint && (
          <p className="lane-hint" role="note">
            {drag.hint}
          </p>
        )}
        {count === 0 && !gap && (
          <p className="lane-empty">
            {readyOnly && stage !== "ready" ? "Hidden while Ready now is on." : empty}
            {readyOnly && stage === "ready" && (
              <>
                {" "}
                <button type="button" className="button button--quiet" onClick={onShowAll}>
                  Show all lanes
                </button>
              </>
            )}
          </p>
        )}
        {rows.map((row) => {
          const tasks = row.lanes[stage].tasks;
          const mine = gap && row.key === drag.rowKey;
          if (tasks.length === 0 && !mine) return null;
          const folded = grouped && collapsed.has(row.key);
          const order = tasks.map((t) => t.task);
          const cards: ReactNode[] = [];
          let seen = 0;
          const gapHere = () => <li key="gap" className="lane-placeholder" aria-hidden="true" style={{ height: drag?.height }} />;
          for (const item of tasks) {
            const lifted = drag?.taskId === item.task.id;
            if (mine && !lifted && seen === drag.index) cards.push(gapHere());
            if (!lifted) seen += 1;
            const look = cardFocus(focus, item.task.id);
            cards.push(
              <LaneCard
                key={item.task.id}
                item={item}
                focus={look.state}
                step={look.number}
                chainable={focus.linked.has(item.task.id)}
                onOpen={onOpen}
                onShowChain={onShowChain}
                order={order}
                showProject={!grouped}
                rowKey={row.key}
                drag={lifted ? (drag.keyboard ? "picked" : "hidden") : null}
                onPointerDown={onPointerDown}
                onKeyDown={onKeyDown}
              />,
            );
          }
          if (mine && seen <= drag.index) cards.push(gapHere());
          return (
            <div className="lane-row" key={row.key}>
              {grouped && <RowHeading row={row} shown={tasks.length} collapsed={folded} onToggle={() => onToggleRow(row.key)} />}
              {!folded && (
                <ul className="lane-list" data-row={row.key} aria-label={`${row.project?.name ?? "No project"}, ${tasksText(tasks.length)}`}>
                  {cards}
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
