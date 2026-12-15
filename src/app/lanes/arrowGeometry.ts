// The chain arrows on a wide screen: one orthogonal path from the earlier task's
// card to the later one's, with a small head. Pure maths on card rectangles
// (in one shared coordinate space), so it is unit tested; ChainArrows measures
// the screen and draws the result.

export interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Arrow {
  /** The line */
  d: string;
  /** The arrow head at the later card */
  head: string;
}

const HEAD = 7;
/** How far a vertical run sits from the card edge it leaves, in the gap between lanes */
const OUT = 12;
/** The sideways step between arrows that share a gap */
const SLOT = 4;

const middle = (r: Rect) => (r.top + r.bottom) / 2;

/** A small triangle with its tip at (x, y), pointing right (1) or left (-1). */
const head = (x: number, y: number, dir: 1 | -1) => `M${x} ${y}l${-dir * HEAD} ${-HEAD / 2}v${HEAD}z`;

/**
 * The arrow from `before` to `after`. A card in a lane further right is reached
 * from its right edge; a card in the same lane, or further left, is joined along
 * the left margin or the gap, so the line never crosses its own cards.
 * `slot` (0, 1, 2…) nudges arrows that would otherwise share a vertical run.
 */
export function routeArrow(before: Rect, after: Rect, slot: number): Arrow {
  const nudge = (slot % 3) * SLOT;
  const y1 = middle(before);
  const y2 = middle(after);
  if (after.left >= before.right) {
    const [x1, x2] = [before.right, after.left];
    const run = Math.min(x1 + OUT + nudge, x2 - SLOT);
    return { d: y1 === y2 ? `M${x1} ${y1}H${x2}` : `M${x1} ${y1}H${run}V${y2}H${x2}`, head: head(x2, y2, 1) };
  }
  if (after.right <= before.left) {
    const [x1, x2] = [before.left, after.right];
    const run = Math.max(x1 - OUT - nudge, x2 + SLOT);
    return { d: y1 === y2 ? `M${x1} ${y1}H${x2}` : `M${x1} ${y1}H${run}V${y2}H${x2}`, head: head(x2, y2, -1) };
  }
  // The same lane: out along the left margin and into the left edge of the later card.
  const [x1, x2] = [before.left, after.left];
  const run = Math.min(x1, x2) - OUT + SLOT - nudge;
  return { d: `M${x1} ${y1}H${run}V${y2}H${x2}`, head: head(x2, y2, 1) };
}
