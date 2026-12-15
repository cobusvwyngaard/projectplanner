// Where everything sits in the wide Sequence diagram: columns are steps, the
// cards of a step are stacked, and every arrow is an orthogonal path. Short
// arrows run in the gap between two neighbouring columns; an arrow that skips
// a step leaves into the gap, runs along a channel above or below all the
// cards, and comes down into the gap in front of its target, so it never
// crosses a card. Cards have one fixed size so no measuring is needed.

import type { SequenceEdge, SequenceGroup } from "../lib/sequence";

export const CARD_W = 232;
export const CARD_H = 92;
/** The gap between two columns, where the vertical parts of the arrows run */
export const GAP_X = 72;
export const GAP_Y = 12;
export const PAD_X = 16;
const CHANNEL = 8;
const CHANNEL_STEP = 7;
const HEAD = 7;

export interface Placed {
  id: string;
  x: number;
  y: number;
}

export interface Route {
  key: string;
  from: string;
  to: string;
  long: boolean;
  /** The line */
  d: string;
  /** The arrow head at the target */
  head: string;
}

export interface Column {
  number: number;
  x: number;
}

export interface Diagram {
  width: number;
  height: number;
  columns: Column[];
  nodes: Placed[];
  routes: Route[];
}

/** The key an edge has in `routes` and in the chain arrows. */
export const edgeKey = (e: Pick<SequenceEdge, "from" | "to">): string => `${e.from}>${e.to}`;

export function layoutDiagram(group: Pick<SequenceGroup, "steps" | "edges">): Diagram {
  const column = new Map<string, number>();
  const row = new Map<string, number>();
  group.steps.forEach((step, c) =>
    step.nodes.forEach((node, r) => {
      column.set(node.id, c);
      row.set(node.id, r);
    }),
  );
  const rows = Math.max(1, ...group.steps.map((s) => s.nodes.length));
  const edges = group.edges.filter((e) => column.has(e.from) && column.has(e.to));

  // Long arrows go above the cards when their ends are in the upper half, else below.
  const cardsHeight = rows * CARD_H + (rows - 1) * GAP_Y;
  const centre = (id: string) => (row.get(id) ?? 0) * (CARD_H + GAP_Y) + CARD_H / 2;
  const above = new Set(edges.filter((e) => e.long && centre(e.from) + centre(e.to) < cardsHeight).map(edgeKey));
  const longs = edges.filter((e) => e.long);
  const topChannels = longs.filter((e) => above.has(edgeKey(e))).length;
  const top = topChannels === 0 ? CHANNEL : CHANNEL * 2 + topChannels * CHANNEL_STEP;
  const bottomY = top + cardsHeight;

  // Each gap holds one vertical run per arrow that uses it: short arrows, and long arrows leaving or entering.
  const gapOf = (e: SequenceEdge, end: "from" | "to"): number => {
    const c = column.get(e[end]) ?? 0;
    return end === "from" ? c : c - 1;
  };
  const verticals = new Map<string, number>();
  const counts = new Map<number, number>();
  const use = (e: SequenceEdge, end: "from" | "to", gap: number) => {
    verticals.set(`${edgeKey(e)}:${end}`, counts.get(gap) ?? 0);
    counts.set(gap, (counts.get(gap) ?? 0) + 1);
  };
  for (const e of edges) {
    if (e.long) {
      use(e, "from", gapOf(e, "from"));
      use(e, "to", gapOf(e, "to"));
    } else use(e, "from", gapOf(e, "from"));
  }
  const gapX = (gap: number, slot: number) => PAD_X + (gap + 1) * (CARD_W + GAP_X) - GAP_X + ((slot + 1) * GAP_X) / ((counts.get(gap) ?? 1) + 1);

  const nodes: Placed[] = [...column].map(([id, c]) => ({
    id,
    x: PAD_X + c * (CARD_W + GAP_X),
    y: top + (row.get(id) ?? 0) * (CARD_H + GAP_Y),
  }));
  const at = new Map(nodes.map((n) => [n.id, n]));

  let nextAbove = 0;
  let nextBelow = 0;
  const routes: Route[] = edges.flatMap((e): Route[] => {
    const a = at.get(e.from);
    const b = at.get(e.to);
    if (!a || !b) return [];
    const x1 = a.x + CARD_W;
    const y1 = a.y + CARD_H / 2;
    const x2 = b.x;
    const y2 = b.y + CARD_H / 2;
    const key = edgeKey(e);
    let d: string;
    if (e.long) {
      const out = gapX(gapOf(e, "from"), verticals.get(`${key}:from`) ?? 0);
      const into = gapX(gapOf(e, "to"), verticals.get(`${key}:to`) ?? 0);
      const channel = above.has(key) ? CHANNEL + nextAbove++ * CHANNEL_STEP : bottomY + CHANNEL + nextBelow++ * CHANNEL_STEP;
      d = `M${x1} ${y1}H${out}V${channel}H${into}V${y2}H${x2}`;
    } else {
      const mid = gapX(gapOf(e, "from"), verticals.get(`${key}:from`) ?? 0);
      d = y1 === y2 ? `M${x1} ${y1}H${x2}` : `M${x1} ${y1}H${mid}V${y2}H${x2}`;
    }
    return [{ key, from: e.from, to: e.to, long: e.long, d, head: `M${x2} ${y2}l${-HEAD} ${-HEAD / 2}v${HEAD}z` }];
  });

  return {
    width: PAD_X * 2 + group.steps.length * CARD_W + Math.max(0, group.steps.length - 1) * GAP_X,
    height: bottomY + (nextBelow === 0 ? CHANNEL : CHANNEL * 2 + nextBelow * CHANNEL_STEP),
    columns: group.steps.map((s, c) => ({ number: s.number, x: PAD_X + c * (CARD_W + GAP_X) })),
    nodes,
    routes,
  };
}
