// The chain arrows on a wide screen: an SVG over the lanes, drawn only for the
// selected task's chain. The cards are measured on the screen, so the arrows
// are worked out again whenever a lane scrolls, the window changes size or the
// cards change. They are drawn, not animated, under "reduce motion".

import { useLayoutEffect, useState, type RefObject } from "react";
import type { TaskEdge } from "../lib/sequence";
import { routeArrow, type Arrow, type Rect } from "./arrowGeometry";

const rectOf = (el: Element, origin: DOMRect): Rect => {
  const r = el.getBoundingClientRect();
  return { left: r.left - origin.left, top: r.top - origin.top, right: r.right - origin.left, bottom: r.bottom - origin.top };
};

/** A card is on screen when some of it shows inside the scrolling lane that holds it. */
function showing(card: Element): boolean {
  const body = card.closest(".lane-body");
  if (!body) return false;
  const c = card.getBoundingClientRect();
  const b = body.getBoundingClientRect();
  return c.bottom > b.top && c.top < b.bottom;
}

function measure(host: HTMLElement, edges: readonly TaskEdge[]): Arrow[] {
  const origin = host.getBoundingClientRect();
  const arrows: Arrow[] = [];
  edges.forEach((edge, i) => {
    const from = host.querySelector(`.lane-card[data-task-id="${CSS.escape(edge.before)}"]`);
    const to = host.querySelector(`.lane-card[data-task-id="${CSS.escape(edge.after)}"]`);
    if (!from || !to || !showing(from) || !showing(to)) return;
    arrows.push(routeArrow(rectOf(from, origin), rectOf(to, origin), i));
  });
  return arrows;
}

const sameArrows = (a: readonly Arrow[], b: readonly Arrow[]) => a.length === b.length && a.every((x, i) => x.d === b[i]?.d && x.head === b[i]?.head);

export function ChainArrows({ edges, host, layout }: { edges: readonly TaskEdge[]; host: RefObject<HTMLElement | null>; layout: unknown }) {
  const [arrows, setArrows] = useState<Arrow[]>([]);

  // `layout` changes whenever the lanes' cards do, so the arrows are measured again.
  useLayoutEffect(() => {
    const el = host.current;
    if (!el) return;
    const draw = () => setArrows((shown) => {
      const next = measure(el, edges);
      return sameArrows(shown, next) ? shown : next;
    });
    draw();
    el.addEventListener("scroll", draw, true);
    window.addEventListener("resize", draw);
    const watch = new ResizeObserver(draw);
    watch.observe(el);
    return () => {
      el.removeEventListener("scroll", draw, true);
      window.removeEventListener("resize", draw);
      watch.disconnect();
    };
  }, [host, edges, layout]);

  return (
    <svg className="chain-arrows" aria-hidden="true" focusable="false">
      {arrows.map((a, i) => (
        <g key={i} className="chain-arrow">
          <path className="chain-arrow-line" d={a.d} />
          <path className="chain-arrow-head" d={a.head} />
        </g>
      ))}
    </svg>
  );
}
