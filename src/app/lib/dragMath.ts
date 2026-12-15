// The sums behind dragging a card between and inside lanes (docs/board-redesign.md
// section 2.0): where a drop lands, which lane changes it means, the ranks to
// save and how fast to scroll near an edge. Pure, so it is unit tested; the
// drag hook only measures the screen and calls these.

import type { TaskStage } from "../../shared/stage";
import type { TaskView } from "../../shared/types";
import { planPlacement, type RankChange } from "./lanes";

/** How long a finger rests on a card before it is picked up. */
export const HOLD_MS = 250;
/** A finger that moves further than this (px) before the hold is over is scrolling, not dragging. */
export const HOLD_SLOP = 8;
/** A mouse starts a drag after moving this far (px). */
export const MOUSE_SLOP = 4;
/** Hovering over a lane tab or the screen edge this long (ms) shows that lane. */
export const SWITCH_MS = 400;
/** The strip (px) at the top and bottom of a lane in which it scrolls on its own. */
export const SCROLL_ZONE = 72;
/** The fastest the lane scrolls on its own (px per frame). */
export const SCROLL_MAX = 18;
/** The strip (px) at the left and right of a phone screen that moves to the next lane when held. */
export const EDGE_ZONE = 28;

export const WAITING_HINT = "Waiting is worked out from “waits for” links.";
const STILL_WAITING_HINT = "This task still waits for something, so it stays in Waiting.";
const DONE_HINT = "Reopen a done task from its menu or its tick box.";

/** What dropping on a lane does to the task's stage. */
export type LaneRule =
  | { kind: "stay" }
  | { kind: "start" }
  | { kind: "stop" }
  | { kind: "finish" }
  | { kind: "refuse"; hint: string };

/** The stage change for a card taken from one lane and dropped on another. */
export function laneRule(from: TaskStage, to: TaskStage): LaneRule {
  if (from === "done") return { kind: "refuse", hint: DONE_HINT };
  if (to === from) return { kind: "stay" };
  if (to === "waiting") return { kind: "refuse", hint: WAITING_HINT };
  if (to === "done") return { kind: "finish" };
  if (to === "doing") return { kind: "start" };
  return from === "doing" ? { kind: "stop" } : { kind: "refuse", hint: STILL_WAITING_HINT };
}

/** Where a drop lands among the cards of a list: how many have their middle above the pointer. */
export function dropIndex(middles: readonly number[], pointerY: number): number {
  return middles.filter((y) => y < pointerY).length;
}

/** What to save for one drop, or null when the card ends up where it started. */
export interface DropPlan {
  rule: LaneRule;
  /** The ranks to save, in order (empty when the move is only to Done) */
  ranks: RankChange[];
}

/**
 * Plan dropping `moved` at `index` among `others`, the cards shown in the
 * target lane and row without it. A drop on the same lane and the same place
 * is nothing to do; Done has no order of its own, so it only changes the stage.
 */
export function planDrop(from: TaskStage, to: TaskStage, moved: Pick<TaskView, "id" | "rank">, others: readonly Pick<TaskView, "id" | "rank">[], index: number, fromIndex: number): DropPlan | null {
  const rule = laneRule(from, to);
  if (rule.kind === "refuse" || rule.kind === "finish") return { rule, ranks: [] };
  const at = Math.min(Math.max(index, 0), others.length);
  if (rule.kind === "stay" && at === fromIndex) return null;
  return { rule, ranks: planPlacement(others, moved, at) };
}

/**
 * Pixels to scroll this frame for a pointer at `position` in a box from `start`
 * to `end`: negative near the start, positive near the end, faster the closer
 * to the edge, and zero outside the strips of `zone` at either end.
 */
export function autoScrollSpeed(position: number, start: number, end: number, zone = SCROLL_ZONE, max = SCROLL_MAX): number {
  if (end - start < zone * 2) return 0;
  if (position < start + zone) return -Math.round(max * Math.min(1, (start + zone - position) / zone));
  if (position > end - zone) return Math.round(max * Math.min(1, (position - (end - zone)) / zone));
  return 0;
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** The first box (with `slack` px around it) that holds the point, or null. */
export function boxAt<T extends { box: Box }>(items: readonly T[], x: number, y: number, slack = 0): T | null {
  return items.find(({ box }) => x >= box.left - slack && x <= box.right + slack && y >= box.top - slack && y <= box.bottom + slack) ?? null;
}

/** True when a pointer has moved further than `slop` px from where it went down. */
export function movedBeyond(dx: number, dy: number, slop: number): boolean {
  return Math.hypot(dx, dy) > slop;
}

/** Which side of a phone screen the pointer is holding at, as a step along the lanes (-1, 1), or 0. */
export function edgeStep(x: number, width: number, zone = EDGE_ZONE): -1 | 0 | 1 {
  if (x < zone) return -1;
  if (x > width - zone) return 1;
  return 0;
}

/** "Picked up X. Now in Ready, position 2." as it is read out. */
export function positionText(lane: string, index: number): string {
  return `Now in ${lane}, position ${index + 1}.`;
}
