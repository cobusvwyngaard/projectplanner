// The Lanes board (docs/board-redesign.md): tasks in lanes by stage, grouped in
// rows by project. Phone first: one lane at a time under a tab strip, swiped
// with CSS scroll-snap; on a wide screen all four lanes sit side by side.
// The same components draw both.

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { TaskStage } from "../../shared/stage";
import { useIsPhone, useNow, useStoredState } from "../hooks";
import { STAGES, lanesModel } from "../lib/lanes";
import { usePlanner } from "../store";
import { EmptyBoard } from "./EmptyBoard";
import { Lane } from "./Lane";
import { FilterButton, FilterSheet, LaneFilters, filtersOn, useLaneFilters } from "./LaneFilters";
import { LaneTabs } from "./LaneTabs";
import { NotesButton, NotesDrawer } from "./NotesDrawer";
import { useCardDrag } from "./useCardDrag";

/** Where the app header makes room for "N ready now". */
export const HEADER_NOTE_ID = "app-header-note";

/** The lane a phone opens on: what can be started now. */
const FIRST_LANE: TaskStage = "ready";

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === "string");
}

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function LanesView({ switcher }: { switcher: ReactNode }) {
  const phone = useIsPhone();
  const me = usePlanner((s) => s.me);
  const tasks = usePlanner((s) => s.tasks);
  const links = usePlanner((s) => s.links);
  const notes = usePlanner((s) => s.notes);
  const projects = usePlanner((s) => s.projects);
  const now = useNow();
  const filters = useLaneFilters();
  const [showOlder, setShowOlder] = useState(false);
  const [collapsedRows, setCollapsedRows] = useStoredState<string[]>("planner.lanes.collapsed", [], isStringList);
  const [active, setActive] = useState<TaskStage>(FIRST_LANE);
  const [filterOpen, setFilterOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);

  const model = useMemo(
    () =>
      lanesModel({
        tasks,
        links: links.values(),
        notes,
        projects,
        me: me.id,
        person: filters.person,
        project: filters.project,
        grouped: filters.grouped,
        now,
        showOlderDone: showOlder,
      }),
    [tasks, links, notes, projects, me.id, filters.person, filters.project, filters.grouped, now, showOlder],
  );
  const collapsed = useMemo(() => new Set(collapsedRows), [collapsedRows]);
  const toggleRow = (key: string) => setCollapsedRows(collapsed.has(key) ? collapsedRows.filter((k) => k !== key) : [...collapsedRows, key]);
  const hasTasks = useMemo(() => [...tasks.values()].some((t) => t.archived_at === null), [tasks]);

  // The lane in view follows the swipe; a tab press scrolls its lane into view.
  const track = useRef<HTMLDivElement>(null);
  /** The lane index a tab press is scrolling towards; scroll events on the way do not change the active tab. */
  const scrollTarget = useRef<number | null>(null);
  const laneLeft = (stage: TaskStage, el: HTMLElement) => STAGES.indexOf(stage) * el.clientWidth;

  useLayoutEffect(() => {
    const el = track.current;
    if (phone && el) el.scrollLeft = laneLeft(active, el);
    // Only when the phone layout (or the board) appears: later moves are the person's own.
  }, [phone, hasTasks]);

  const select = (stage: TaskStage) => {
    setActive(stage);
    const el = track.current;
    if (!phone || !el) return;
    const left = laneLeft(stage, el);
    scrollTarget.current = Math.abs(el.scrollLeft - left) > 1 ? STAGES.indexOf(stage) : null;
    el.scrollTo({ left, behavior: reducedMotion() ? "auto" : "smooth" });
  };

  const clearTarget = () => {
    scrollTarget.current = null;
  };

  const onScroll = () => {
    const el = track.current;
    if (!el || el.clientWidth === 0) return;
    const at = Math.round(el.scrollLeft / el.clientWidth);
    if (scrollTarget.current !== null) {
      if (at === scrollTarget.current && Math.abs(el.scrollLeft - at * el.clientWidth) < 2) scrollTarget.current = null;
      return;
    }
    const stage = STAGES[at];
    if (stage) setActive(stage);
  };

  const { view, announcement, pointerDown, keyDown } = useCardDrag({ rows: model.rows, active, phone, onSwitch: select });

  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => setSlot(document.getElementById(HEADER_NOTE_ID)), []);

  return (
    <div className="lanes">
      <div className="lanes-bar">
        {switcher}
        {!phone && <LaneFilters filters={filters} />}
        <div className="lanes-tools">
          {phone && <FilterButton on={filtersOn(filters)} onClick={() => setFilterOpen(true)} />}
          <NotesButton onClick={() => setNotesOpen(true)} />
        </div>
      </div>
      {!hasTasks ? (
        <EmptyBoard />
      ) : (
        <>
          {phone && <LaneTabs counts={model.counts} active={active} onSelect={select} dropOn={view?.tab ?? null} />}
          <div className="lanes-track" ref={track} onScroll={onScroll} onPointerDown={clearTarget}>
            {STAGES.map((stage) => (
              <Lane
                key={stage}
                stage={stage}
                rows={model.rows}
                grouped={filters.grouped}
                phone={phone}
                active={active === stage}
                count={model.counts[stage]}
                collapsed={collapsed}
                onToggleRow={toggleRow}
                olderDone={model.olderDone}
                showOlder={showOlder}
                onToggleOlder={() => setShowOlder(!showOlder)}
                drag={view}
                onPointerDown={pointerDown}
                onKeyDown={keyDown}
              />
            ))}
          </div>
        </>
      )}
      <div className="visually-hidden" role="status" aria-live="polite">
        {announcement}
      </div>
      {slot && createPortal(`${model.readyNow} ready now`, slot)}
      {filterOpen && phone && <FilterSheet filters={filters} onClose={() => setFilterOpen(false)} />}
      {notesOpen && <NotesDrawer onClose={() => setNotesOpen(false)} />}
    </div>
  );
}
