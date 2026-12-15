// Arrow-key movement between the cards of the Lanes board: up and down inside a
// lane, left and right to the neighbouring lane (the nearest card by height).
// Pure; the view reads the cards' places off the screen and focuses the answer.

import type { TaskStage } from "../../shared/stage";
import type { Id } from "../../shared/types";
import { STAGES } from "./lanes";

export type NavWay = "up" | "down" | "left" | "right";

export interface NavCard {
  id: Id;
  stage: TaskStage;
  /** The middle of the card, top to bottom, in one shared scale */
  middle: number;
}

/**
 * The card an arrow key moves to from `from`, or null at an edge. `cards` are
 * in reading order (each lane top to bottom). Left and right skip empty lanes.
 */
export function neighbourCard(cards: readonly NavCard[], from: Id, way: NavWay): Id | null {
  const here = cards.find((c) => c.id === from);
  if (!here) return null;
  if (way === "up" || way === "down") {
    const lane = cards.filter((c) => c.stage === here.stage);
    return lane[lane.indexOf(here) + (way === "up" ? -1 : 1)]?.id ?? null;
  }
  const step = way === "left" ? -1 : 1;
  for (let at = STAGES.indexOf(here.stage) + step; at >= 0 && at < STAGES.length; at += step) {
    const lane = cards.filter((c) => c.stage === STAGES[at]);
    let nearest: NavCard | undefined;
    for (const card of lane) {
      if (!nearest || Math.abs(card.middle - here.middle) < Math.abs(nearest.middle - here.middle)) nearest = card;
    }
    if (nearest) return nearest.id;
  }
  return null;
}
