// Dragging a lane card (docs/board-redesign.md section 2.0), with pointer events
// and no library. A mouse starts after a 4 px move; a finger or pen must rest on
// the card for about 250 ms first (a move before that is a scroll, so scrolling
// is never taken over). While a card is lifted a clone follows the pointer, the
// original is hidden and a gap shows where it would land. The keyboard picks a
// card up with Space and moves it with the arrow keys. The sums live in
// lib/dragMath.ts; this file measures the screen and keeps the state.

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import type { TaskStage } from "../../shared/stage";
import type { Id, TaskView } from "../../shared/types";
import {
  HOLD_MS,
  HOLD_SLOP,
  MOUSE_SLOP,
  SWITCH_MS,
  autoScrollSpeed,
  boxAt,
  dropIndex,
  edgeStep,
  laneRule,
  movedBeyond,
  planDrop,
  positionText,
  type Box,
} from "../lib/dragMath";
import { taskTitle } from "../lib/items";
import { STAGES, type LaneRow } from "../lib/lanes";
import { showToast } from "../toast";
import { dropTask } from "./moves";
import { STAGE_INFO } from "./stages";

/** What the lanes draw while a card is lifted. */
export interface DragView {
  taskId: Id;
  rowKey: string;
  /** The lane the card would land in, or null while the pointer is outside the lanes */
  stage: TaskStage | null;
  /** Where among the cards of its row in that lane (without the lifted card) */
  index: number;
  /** The lane would refuse the card (Waiting is derived) */
  refused: boolean;
  /** Show a gap at `index` */
  placeholder: boolean;
  /** The lane tab under the pointer (phone) */
  tab: TaskStage | null;
  /** Height of the lifted card, for the gap */
  height: number;
  /** Why the lane refuses the card, to show in it */
  hint: string | null;
  /** Lifted with the keyboard: the card stays in place and keeps focus */
  keyboard: boolean;
}

interface Options {
  rows: readonly LaneRow[];
  /** The lane in view on a phone */
  active: TaskStage;
  phone: boolean;
  onSwitch: (stage: TaskStage) => void;
}

interface Target {
  stage: TaskStage;
  index: number;
  tab: TaskStage | null;
}

interface Session {
  task: TaskView;
  from: TaskStage;
  fromIndex: number;
  rowKey: string;
  card: HTMLElement;
  /** null for the keyboard */
  pointerId: number | null;
  touch: boolean;
  phase: "pending" | "active";
  startX: number;
  startY: number;
  x: number;
  y: number;
  grabX: number;
  grabY: number;
  height: number;
  target: Target | null;
  clone: HTMLElement | null;
  hold: number | undefined;
  hoverKey: string | null;
  hoverTimer: number | undefined;
  frame: number | undefined;
}

interface StageBox {
  stage: TaskStage;
  el: HTMLElement;
  box: Box;
}

/** Drop slack (px) around a lane on a wide screen, so the gap between lanes still counts as a lane. */
const LANE_SLACK = 10;

/** How far (px) above a finger the lifted card floats. */
const TOUCH_LIFT = 16;

const boxOf = (el: Element): Box => {
  const r = el.getBoundingClientRect();
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
};

/** The lanes or tabs on screen; lanes out of view on a phone are inert and left out. */
function stageBoxes(selector: string, read: (el: HTMLElement) => string | undefined): StageBox[] {
  const found: StageBox[] = [];
  for (const el of document.querySelectorAll<HTMLElement>(selector)) {
    const stage = STAGES.find((x) => x === read(el));
    if (stage && !el.closest("[inert]")) found.push({ stage, el, box: boxOf(el) });
  }
  return found;
}

const laneBoxes = () => stageBoxes("[data-lane]", (el) => el.dataset.lane);
const tabBoxes = () => stageBoxes("[data-lane-tab]", (el) => el.dataset.laneTab);

/** The middle of each card in a lane's list for one row, top to bottom, without the lifted card. */
function cardMiddles(lane: HTMLElement, rowKey: string, taskId: Id): number[] {
  const list = lane.querySelector(`.lane-list[data-row="${CSS.escape(rowKey)}"]`);
  const middles: number[] = [];
  for (const card of list?.querySelectorAll<HTMLElement>(":scope > .lane-card") ?? []) {
    if (card.dataset.taskId === taskId) continue;
    const { top, bottom } = boxOf(card);
    middles.push((top + bottom) / 2);
  }
  return middles;
}

const vibrate = () => {
  if ("vibrate" in navigator) navigator.vibrate(12);
};

function createDrag(read: () => Options, show: (view: DragView | null) => void, say: (text: string) => void) {
  let s: Session | null = null;

  const tasksIn = (rowKey: string, stage: TaskStage, except: Id): TaskView[] =>
    (read().rows.find((r) => r.key === rowKey)?.lanes[stage].tasks ?? []).map((t) => t.task).filter((t) => t.id !== except);

  const describe = (session: Session, target: Target | null): string => {
    if (!target) return "Outside the lanes. Letting go cancels the move.";
    const label = STAGE_INFO[target.stage].label;
    const rule = laneRule(session.from, target.stage);
    if (rule.kind === "refuse") return `${label}. ${rule.hint}`;
    if (rule.kind === "finish") return `${label}. Letting go marks it done.`;
    return positionText(label, target.index);
  };

  const viewOf = (session: Session, target: Target | null): DragView => {
    const rule = target ? laneRule(session.from, target.stage) : null;
    const home = target !== null && target.stage === session.from && target.index === session.fromIndex;
    return {
      taskId: session.task.id,
      rowKey: session.rowKey,
      stage: target?.stage ?? null,
      index: target?.index ?? 0,
      refused: rule?.kind === "refuse",
      hint: rule?.kind === "refuse" ? rule.hint : null,
      placeholder: rule !== null && (rule.kind === "stay" || rule.kind === "start" || rule.kind === "stop") && !(session.pointerId === null && home),
      tab: target?.tab ?? null,
      height: session.height,
      keyboard: session.pointerId === null,
    };
  };

  const setTarget = (session: Session, target: Target | null) => {
    const before = session.target;
    const same = before?.stage === target?.stage && before?.index === target?.index && before?.tab === target?.tab;
    if (same) return;
    session.target = target;
    show(viewOf(session, target));
    // A finger or mouse sees where the card is going; only a keyboard drag is described aloud, and the drop for both.
    if (session.pointerId === null) say(describe(session, target));
  };

  const hover = (session: Session, key: string | null, run: () => void) => {
    if (session.hoverKey === key) return;
    window.clearTimeout(session.hoverTimer);
    session.hoverKey = key;
    if (key === null) return;
    session.hoverTimer = window.setTimeout(() => {
      run();
      // An edge keeps moving along the lanes while it is held; a tab switches once.
      if (key.startsWith("edge")) session.hoverKey = null;
    }, SWITCH_MS);
  };

  /** Work out what the pointer is over now. */
  const locate = (session: Session) => {
    const { x, y } = session;
    const { phone, onSwitch } = read();
    const tab = boxAt(tabBoxes(), x, y);
    if (tab) {
      hover(session, `tab:${tab.stage}`, () => onSwitch(tab.stage));
      return setTarget(session, { stage: tab.stage, index: 0, tab: tab.stage });
    }
    const step = phone ? edgeStep(x, window.innerWidth) : 0;
    hover(session, step !== 0 ? `edge:${step}` : null, () => {
      const next = STAGES[STAGES.indexOf(read().active) + step];
      if (next) onSwitch(next);
    });
    const lane = boxAt(laneBoxes(), x, y, phone ? 0 : LANE_SLACK);
    setTarget(session, lane ? { stage: lane.stage, index: dropIndex(cardMiddles(lane.el, session.rowKey, session.task.id), y), tab: null } : null);
  };

  const place = (session: Session) => {
    const { clone } = session;
    if (!clone) return;
    // A mouse holds the card where it took it. A finger would hide it, so the card floats just above the
    // finger (and the lane tabs stay in sight), kept inside the screen.
    const left = session.touch ? Math.min(Math.max(8, session.x - clone.offsetWidth / 2), window.innerWidth - clone.offsetWidth - 8) : session.x - session.grabX;
    const top = session.touch ? session.y - session.height - TOUCH_LIFT : session.y - session.grabY;
    clone.style.transform = `translate3d(${left}px, ${top}px, 0)`;
  };

  /** Scroll the lane under the pointer when it is near the top or bottom edge, every frame. */
  const tick = () => {
    const session = s;
    if (!session || session.phase !== "active" || session.pointerId === null) return;
    const lane = boxAt(laneBoxes(), session.x, session.y, read().phone ? 0 : LANE_SLACK);
    const body = lane?.el.querySelector<HTMLElement>(".lane-body");
    if (body) {
      const { top, bottom } = boxOf(body);
      const speed = autoScrollSpeed(session.y, top, bottom);
      if (speed !== 0) {
        body.scrollTop += speed;
        locate(session);
      }
    }
    session.frame = window.requestAnimationFrame(tick);
  };

  const onContextMenu = (e: Event) => e.preventDefault();
  const onSelectStart = (e: Event) => e.preventDefault();
  const onTouchMove = (e: TouchEvent) => {
    if (s?.phase === "active" && e.cancelable) e.preventDefault();
  };

  const end = () => {
    const session = s;
    if (!session) return;
    s = null;
    window.clearTimeout(session.hold);
    window.clearTimeout(session.hoverTimer);
    if (session.frame !== undefined) window.cancelAnimationFrame(session.frame);
    session.clone?.remove();
    document.documentElement.classList.remove("is-card-dragging");
    window.removeEventListener("pointermove", onMove);
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("pointercancel", onCancel);
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("contextmenu", onContextMenu);
    window.removeEventListener("selectstart", onSelectStart);
    window.removeEventListener("touchmove", onTouchMove);
    if (session.pointerId !== null && document.documentElement.hasPointerCapture(session.pointerId)) document.documentElement.releasePointerCapture(session.pointerId);
    show(null);
  };

  const cancel = (text: string) => {
    if (!s) return;
    const session = s;
    end();
    if (text) say(text);
    if (session.pointerId === null) refocus(session.task.id);
  };

  const refocus = (id: Id) => {
    window.requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-task-id="${CSS.escape(id)}"]`)?.focus());
  };

  const drop = () => {
    const session = s;
    if (!session) return;
    const target = session.target;
    const title = taskTitle(session.task);
    if (!target) return cancel(`Cancelled. ${title} is back in ${STAGE_INFO[session.from].label}.`);
    const rule = laneRule(session.from, target.stage);
    if (rule.kind === "refuse") {
      showToast(rule.hint);
      return cancel(`${rule.hint} ${title} is back in ${STAGE_INFO[session.from].label}.`);
    }
    const fromIndex = session.fromIndex;
    const plan = planDrop(session.from, target.stage, session.task, tasksIn(session.rowKey, target.stage, session.task.id), target.index, fromIndex);
    end();
    vibrate();
    say(plan ? `Dropped ${title} in ${STAGE_INFO[target.stage].label}.` : `${title} stays where it was.`);
    if (session.pointerId === null) refocus(session.task.id);
    if (plan) void dropTask(session.task, plan);
  };

  const activate = (session: Session) => {
    if (s !== session || session.phase === "active") return;
    window.clearTimeout(session.hold);
    session.phase = "active";
    const rect = session.card.getBoundingClientRect();
    session.height = rect.height;
    window.addEventListener("selectstart", onSelectStart);
    vibrate();
    if (session.pointerId !== null) {
      session.grabX = session.startX - rect.left;
      session.grabY = session.startY - rect.top;
      const copy = session.card.cloneNode(true);
      if (copy instanceof HTMLElement) {
        copy.removeAttribute("data-task-id");
        copy.setAttribute("aria-hidden", "true");
        copy.setAttribute("inert", "");
        copy.classList.add("lane-card--lifted");
        copy.style.width = `${rect.width}px`;
        document.body.append(copy);
        session.clone = copy;
      }
      document.documentElement.setPointerCapture(session.pointerId);
      document.documentElement.classList.add("is-card-dragging");
      place(session);
      session.target = null;
      locate(session);
      session.frame = window.requestAnimationFrame(tick);
    } else {
      show(viewOf(session, session.target));
    }
    say(`Picked up ${taskTitle(session.task)}. ${describe(session, session.target)}`);
  };

  function onMove(e: PointerEvent) {
    const session = s;
    if (!session || e.pointerId !== session.pointerId) return;
    session.x = e.clientX;
    session.y = e.clientY;
    if (session.phase === "pending") {
      const far = movedBeyond(e.clientX - session.startX, e.clientY - session.startY, session.touch ? HOLD_SLOP : MOUSE_SLOP);
      if (!far) return;
      // A finger that moves first is scrolling; a mouse that moves is dragging.
      return session.touch ? end() : activate(session);
    }
    place(session);
    locate(session);
  }

  function onUp(e: PointerEvent) {
    const session = s;
    if (!session || e.pointerId !== session.pointerId) return;
    if (session.phase === "pending") return end();
    drop();
    // The release must not also press the card it ends on.
    const swallow = (click: Event) => click.stopPropagation();
    window.addEventListener("click", swallow, { capture: true, once: true });
    window.setTimeout(() => window.removeEventListener("click", swallow, true), 100);
  }

  function onCancel(e: PointerEvent) {
    if (s && e.pointerId === s.pointerId) cancel(s.phase === "active" ? `Cancelled. ${taskTitle(s.task)} is back in ${STAGE_INFO[s.from].label}.` : "");
  }

  /** Keys while a card is lifted (pointer or keyboard). */
  function onKey(e: KeyboardEvent) {
    const session = s;
    if (!session || session.phase !== "active") return;
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      return cancel(`Cancelled. ${taskTitle(session.task)} is back in ${STAGE_INFO[session.from].label}.`);
    }
    if (session.pointerId !== null) return;
    const target = session.target;
    if (!target) return;
    if (e.key === " " || e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      return drop();
    }
    if (e.key === "Tab") return cancel("");
    const { onSwitch } = read();
    let { stage, index } = target;
    if (e.key === "ArrowUp") index -= 1;
    else if (e.key === "ArrowDown") index += 1;
    else if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      const next = STAGES[STAGES.indexOf(stage) + (e.key === "ArrowLeft" ? -1 : 1)];
      if (!next) return e.preventDefault();
      stage = next;
    } else return;
    e.preventDefault();
    e.stopPropagation();
    const count = tasksIn(session.rowKey, stage, session.task.id).length;
    index = Math.min(Math.max(index, 0), count);
    if (stage !== target.stage) onSwitch(stage);
    setTarget(session, { stage, index, tab: null });
  }

  const begin = (task: TaskView, from: TaskStage, rowKey: string, card: HTMLElement, pointer: { id: number; touch: boolean; x: number; y: number } | null): Session | null => {
    if (s || from === "done") return null;
    // Its place among the others is its place in the lane, since it is not one of them.
    const fromIndex = Math.max(0, (read().rows.find((r) => r.key === rowKey)?.lanes[from].tasks ?? []).findIndex((t) => t.task.id === task.id));
    const rect = card.getBoundingClientRect();
    const session: Session = {
      task,
      from,
      fromIndex,
      rowKey,
      card,
      pointerId: pointer?.id ?? null,
      touch: pointer?.touch ?? false,
      phase: "pending",
      startX: pointer?.x ?? rect.left,
      startY: pointer?.y ?? rect.top,
      x: pointer?.x ?? rect.left,
      y: pointer?.y ?? rect.top,
      grabX: 0,
      grabY: 0,
      height: rect.height,
      target: { stage: from, index: fromIndex, tab: null },
      clone: null,
      hold: undefined,
      hoverKey: null,
      hoverTimer: undefined,
      frame: undefined,
    };
    s = session;
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("contextmenu", onContextMenu);
    return session;
  };

  return {
    pointerDown(e: ReactPointerEvent<HTMLElement>, task: TaskView, stage: TaskStage, rowKey: string) {
      if (!e.isPrimary || (e.pointerType === "mouse" && e.button !== 0)) return;
      if (e.target instanceof Element && e.target.closest(".lane-check, .lane-card-menu")) return;
      const touch = e.pointerType !== "mouse";
      const session = begin(task, stage, rowKey, e.currentTarget, { id: e.pointerId, touch, x: e.clientX, y: e.clientY });
      if (!session) return;
      window.addEventListener("pointermove", onMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onCancel);
      if (touch) {
        window.addEventListener("touchmove", onTouchMove, { passive: false });
        session.hold = window.setTimeout(() => activate(session), HOLD_MS);
      }
    },
    keyDown(e: ReactKeyboardEvent<HTMLElement>, task: TaskView, stage: TaskStage, rowKey: string) {
      if (e.target !== e.currentTarget || (e.key !== " " && e.key !== "Enter")) return;
      const session = begin(task, stage, rowKey, e.currentTarget, null);
      if (!session) return;
      e.preventDefault();
      activate(session);
    },
    dispose: end,
  };
}

export function useCardDrag(options: Options) {
  const [view, setView] = useState<DragView | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const latest = useRef(options);
  useLayoutEffect(() => {
    latest.current = options;
  });
  const [drag] = useState(() => createDrag(() => latest.current, setView, setAnnouncement));
  useEffect(() => drag.dispose, [drag]);
  return { view, announcement, pointerDown: drag.pointerDown, keyDown: drag.keyDown };
}
