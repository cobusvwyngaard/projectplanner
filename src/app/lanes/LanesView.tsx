// The Lanes board (docs/board-redesign.md): tasks in lanes by stage, grouped in
// rows by project. Phone first: one lane at a time under a tab strip, swiped
// with CSS scroll-snap; on a wide screen all four lanes side by side. The same
// components draw both. Selecting a task lights up its chain (section 2.5); Jump
// and the keyboard move around (section 2.7).

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { TaskStage } from "../../shared/stage";
import type { Id, ItemRef, TaskView } from "../../shared/types";
import { KeyboardIcon } from "../components/icons";
import { ShortcutsDialog } from "../board/ShortcutsDialog";
import { isTypingTarget } from "../board/shortcuts";
import { useIsPhone, useNow, useStoredState } from "../hooks";
import { chainGroup, chainLaneCounts, laneChain, stepFrom } from "../lib/chain";
import { taskTitle } from "../lib/items";
import { neighbourCard, type NavCard, type NavWay } from "../lib/laneNav";
import { PERSON_PARAM, READY_PARAM, STAGES, lanesModel } from "../lib/lanes";
import { openItem, setParam, setProjectFilter, showInMap, useLocation } from "../router";
import { usePlanner } from "../store";
import { ChainArrows } from "./ChainArrows";
import { ChainBar, ChainSheet } from "./ChainSheet";
import { EmptyBoard } from "./EmptyBoard";
import type { LaneFocus } from "./focus";
import { JumpButton, JumpDialog } from "./Jump";
import { Lane } from "./Lane";
import { FilterButton, FilterSheet, LaneFilters, filtersOn, useLaneFilters } from "./LaneFilters";
import { LaneTabs } from "./LaneTabs";
import { finishTask, startTask, stopTask } from "./moves";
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

const ARROWS: Readonly<Record<string, NavWay>> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };

/** A task to bring into view: its lane, its place in the lane and, for a key press, focus. */
interface Reveal {
  id: Id;
  focus: boolean;
  /** The filters were already cleared once for it */
  cleared: boolean;
}

const cardOf = (root: ParentNode | null, id: Id): HTMLElement | null => root?.querySelector<HTMLElement>(`.lane-card[data-task-id="${CSS.escape(id)}"]`) ?? null;

/** True while a modal dialog or sheet covers the board (the item panel beside the page does not count). */
const modalOpen = () => document.querySelector('[role="dialog"][aria-modal="true"], dialog[open]') !== null;

export function LanesView({ switcher }: { switcher: ReactNode }) {
  const phone = useIsPhone();
  const me = usePlanner((s) => s.me);
  const tasks = usePlanner((s) => s.tasks);
  const links = usePlanner((s) => s.links);
  const notes = usePlanner((s) => s.notes);
  const projects = usePlanner((s) => s.projects);
  const now = useNow();
  const filters = useLaneFilters();
  const item = useLocation().search.get("item");
  const [showOlder, setShowOlder] = useState(false);
  const [collapsedRows, setCollapsedRows] = useStoredState<string[]>("planner.lanes.collapsed", [], isStringList);
  const [active, setActive] = useState<TaskStage>(FIRST_LANE);
  const [filterOpen, setFilterOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [selected, setSelected] = useState<Id | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [reveal, setReveal] = useState<Reveal | null>(null);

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
        readyOnly: filters.ready,
      }),
    [tasks, links, notes, projects, me.id, filters.person, filters.project, filters.grouped, filters.ready, now, showOlder],
  );
  const collapsed = useMemo(() => new Set(collapsedRows), [collapsedRows]);
  const toggleRow = (key: string) => setCollapsedRows(collapsed.has(key) ? collapsedRows.filter((k) => k !== key) : [...collapsedRows, key]);
  const hasTasks = useMemo(() => [...tasks.values()].some((t) => t.archived_at === null), [tasks]);

  // The chain of the selected task, across every project and person.
  const group = useMemo(() => chainGroup(tasks, links.values()), [tasks, links]);
  const current = selected !== null && group.tasks.has(selected) ? selected : null;
  const chain = useMemo(() => (current === null ? null : laneChain(group, current, model.stages)), [group, current, model.stages]);
  const shown = useMemo(() => new Set(model.rows.flatMap((r) => STAGES.flatMap((s) => r.lanes[s].tasks.map((t) => t.task.id)))), [model.rows]);
  const chainCounts = useMemo(() => (chain ? chainLaneCounts(chain, shown) : null), [chain, shown]);
  const linked = useMemo(() => new Set(group.taskEdges.flatMap((e) => [e.before, e.after])), [group]);
  const focus = useMemo<LaneFocus>(() => ({ selected: current, numbers: chain?.numbers ?? null, linked }), [current, chain, linked]);
  const previous = useMemo(() => (current === null ? null : stepFrom(group, current, "previous")), [group, current]);
  const next = useMemo(() => (current === null ? null : stepFrom(group, current, "next")), [group, current]);
  const currentTask = current === null ? undefined : tasks.get(current);

  // The lane in view follows the swipe; a tab press scrolls its lane into view.
  const track = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  /** The lane index a tab press is scrolling towards; scroll events on the way do not change the active tab. */
  const scrollTarget = useRef<number | null>(null);
  const laneLeft = (lane: TaskStage, el: HTMLElement) => STAGES.indexOf(lane) * el.clientWidth;

  useLayoutEffect(() => {
    const el = track.current;
    if (phone && el) el.scrollLeft = laneLeft(active, el);
    // Only when the phone layout (or the board) appears: later moves are the person's own.
  }, [phone, hasTasks]);

  const select = (lane: TaskStage) => {
    setActive(lane);
    const el = track.current;
    if (!phone || !el) return;
    const left = laneLeft(lane, el);
    scrollTarget.current = Math.abs(el.scrollLeft - left) > 1 ? STAGES.indexOf(lane) : null;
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
    const lane = STAGES[at];
    if (lane) setActive(lane);
  };

  const { view, announcement, pointerDown, keyDown } = useCardDrag({ rows: model.rows, active, phone, onSwitch: select });

  const [slot, setSlot] = useState<HTMLElement | null>(null);
  useEffect(() => setSlot(document.getElementById(HEADER_NOTE_ID)), []);

  // --- Selecting, the chain and moving along it ---------------------------------

  const clear = () => {
    setSelected(null);
    setSheetOpen(false);
  };
  const onOpen = useCallback((task: TaskView) => {
    setSelected(task.id);
    openItem({ type: "task", id: task.id });
  }, []);
  const onShowChain = useCallback((task: TaskView) => {
    setSelected(task.id);
    setSheetOpen(true);
  }, []);
  /** Select a task, bring it into view and, when the panel is open, show it there too. */
  const go = (id: Id, withFocus: boolean) => {
    setSelected(id);
    setReveal({ id, focus: withFocus, cleared: false });
    if (item !== null) openItem({ type: "task", id });
  };

  // Bring a task into view: its lane, its place in the lane. A task a filter or the Done window hides
  // shows the whole board first.
  useEffect(() => {
    if (reveal === null) return;
    const lane = model.stages.get(reveal.id);
    if (lane === undefined) return setReveal(null);
    const card = cardOf(track.current, reveal.id);
    if (card === null) {
      if (reveal.cleared) return setReveal(null);
      setReveal({ ...reveal, cleared: true });
      setParam(PERSON_PARAM, null);
      setProjectFilter("all");
      setParam(READY_PARAM, null);
      if (lane === "done") setShowOlder(true);
      return;
    }
    setReveal(null);
    select(lane);
    const body = card.closest<HTMLElement>(".lane-body");
    if (body) {
      const here = card.getBoundingClientRect();
      const room = body.getBoundingClientRect();
      body.scrollTo({ top: body.scrollTop + here.top - room.top - (body.clientHeight - here.height) / 2, behavior: reducedMotion() ? "auto" : "smooth" });
    }
    if (reveal.focus) window.requestAnimationFrame(() => card.focus({ preventScroll: true }));
  }, [reveal, model]);

  const jumpTo = (ref: ItemRef) => {
    setJumpOpen(false);
    if (ref.type === "task") {
      setSelected(ref.id);
      setReveal({ id: ref.id, focus: false, cleared: false });
    }
    openItem(ref);
  };

  // --- The keyboard ----------------------------------------------------------------

  /** The cards on the board, lane by lane, with where they are on the screen. */
  const navCards = (): NavCard[] =>
    [...(track.current?.querySelectorAll<HTMLElement>(".lane-card") ?? [])].flatMap((el) => {
      const lane = STAGES.find((s) => s === el.dataset.stage);
      const id = el.dataset.taskId;
      if (lane === undefined || id === undefined) return [];
      const box = el.getBoundingClientRect();
      return [{ id, stage: lane, middle: (box.top + box.bottom) / 2 }];
    });

  const moveFocus = (from: Id, way: NavWay) => {
    const to = neighbourCard(navCards(), from, way);
    const card = to === null ? null : cardOf(track.current, to);
    if (to === null || card === null) return;
    const lane = model.stages.get(to);
    if (lane !== undefined && lane !== model.stages.get(from)) select(lane);
    // A lane out of view on a phone cannot take focus until it has been brought in.
    if (phone) window.requestAnimationFrame(() => card.focus({ preventScroll: true }));
    else card.focus();
  };

  const refocus = (id: Id) => {
    window.requestAnimationFrame(() => {
      const active = document.activeElement;
      if (active && active !== document.body) return;
      const card = cardOf(track.current, id);
      if (card && !card.closest("[inert]")) card.focus({ preventScroll: true });
    });
  };

  // The listener is hung again after each render so it reads the latest state.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = document.activeElement;
      const typing = isTypingTarget(e.target) || isTypingTarget(target);
      const covered = modalOpen();
      if (!covered && (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setJumpOpen(true);
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || typing || covered) return;
      if (e.target instanceof Element && e.target.closest('[role="menu"]')) return;

      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (key === "/") {
        e.preventDefault();
        return setJumpOpen(true);
      }
      if (key === "?") {
        e.preventDefault();
        return setShortcutsOpen(true);
      }
      if (key === "Escape") {
        // With the panel open, Escape closes it first; the chain stays until the next press.
        if (item === null && current !== null) clear();
        return;
      }

      const card = target instanceof Element ? target.closest<HTMLElement>(".lane-card") : null;
      const onCard = card !== null && (target === card || (target instanceof Element && target.classList.contains("lane-card-main")));
      const cardId = card?.dataset.taskId;
      const idle = target === null || target === document.body || (target instanceof HTMLElement && target.id === "main");
      const subject = cardId ?? (idle ? current : null);

      const way = ARROWS[key];
      if (way !== undefined) {
        if (!onCard || cardId === undefined) return;
        e.preventDefault();
        return moveFocus(cardId, way);
      }
      if (subject === null || subject === undefined) return;
      if (key === "[" || key === "]") {
        // Along the chain being followed; from the focused card when nothing is selected yet.
        const to = stepFrom(group, current ?? subject, key === "[" ? "previous" : "next");
        e.preventDefault();
        if (to !== null) go(to, true);
        return;
      }
      const task = tasks.get(subject);
      const lane = model.stages.get(subject);
      if (!task || lane === undefined || lane === "done") return;
      if (key === "d") {
        e.preventDefault();
        void (lane === "doing" ? stopTask(task) : startTask(task)).then(() => refocus(subject));
      } else if (key === "x") {
        e.preventDefault();
        void finishTask(task).then(() => refocus(subject));
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  const onBackground = (e: MouseEvent) => {
    if (current !== null && e.target instanceof Element && !e.target.closest(".lane-card, button, a, select, input, .chain-bar")) clear();
  };

  return (
    <div className="lanes">
      <div className="lanes-bar">
        {switcher}
        {!phone && <LaneFilters filters={filters} readyNow={model.readyNow} />}
        <div className="lanes-tools">
          <JumpButton onClick={() => setJumpOpen(true)} />
          {phone && <FilterButton on={filtersOn(filters) || filters.ready} onClick={() => setFilterOpen(true)} />}
          <NotesButton onClick={() => setNotesOpen(true)} />
          {!phone && (
            <button type="button" className="button button--quiet lane-tool" aria-label="Keyboard shortcuts" onClick={() => setShortcutsOpen(true)}>
              <KeyboardIcon size={18} />
            </button>
          )}
        </div>
      </div>
      {currentTask && (
        <ChainBar
          chain={chain}
          title={taskTitle(currentTask)}
          phone={phone}
          previous={previous}
          next={next}
          onGo={(id) => go(id, false)}
          onClear={clear}
          onSteps={() => setSheetOpen(true)}
        />
      )}
      {!hasTasks ? (
        <EmptyBoard />
      ) : (
        <>
          {phone && <LaneTabs counts={model.counts} active={active} onSelect={select} dropOn={view?.tab ?? null} chain={chainCounts} />}
          <div className="lanes-stage" ref={stage} onClick={onBackground}>
            <div className="lanes-track" ref={track} onScroll={onScroll} onPointerDown={clearTarget}>
              {STAGES.map((lane) => (
                <Lane
                  key={lane}
                  stage={lane}
                  rows={model.rows}
                  grouped={filters.grouped}
                  phone={phone}
                  active={active === lane}
                  count={model.counts[lane]}
                  collapsed={collapsed}
                  onToggleRow={toggleRow}
                  olderDone={model.olderDone}
                  showOlder={showOlder}
                  onToggleOlder={() => setShowOlder(!showOlder)}
                  drag={view}
                  focus={focus}
                  readyOnly={filters.ready}
                  onShowAll={() => setParam(READY_PARAM, null)}
                  onOpen={onOpen}
                  onShowChain={onShowChain}
                  onPointerDown={pointerDown}
                  onKeyDown={keyDown}
                />
              ))}
            </div>
            {!phone && chain && <ChainArrows edges={chain.edges} host={stage} layout={model} />}
          </div>
        </>
      )}
      <div className="visually-hidden" role="status" aria-live="polite">
        {announcement}
      </div>
      {slot && createPortal(`${model.readyNow} ready now`, slot)}
      {filterOpen && phone && <FilterSheet filters={filters} readyNow={model.readyNow} onClose={() => setFilterOpen(false)} />}
      {notesOpen && <NotesDrawer onClose={() => setNotesOpen(false)} />}
      {jumpOpen && <JumpDialog onChoose={jumpTo} onShowInMap={showInMap} onClose={() => setJumpOpen(false)} />}
      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      {phone && sheetOpen && chain !== null && item === null && (
        <ChainSheet
          chain={chain}
          previous={previous}
          next={next}
          onGo={(id) => go(id, false)}
          onClear={clear}
          onClose={() => setSheetOpen(false)}
        />
      )}
    </div>
  );
}
