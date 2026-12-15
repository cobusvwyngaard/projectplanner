// The Sequence on a wide screen: columns are steps, cards stack inside a
// column, and arrows are SVG paths with orthogonal routing (geometry.ts).
// With a task selected only its chain's arrows are at full strength.

import { useMemo } from "react";
import type { SequenceProject } from "../lib/sequence";
import { CARD_H, CARD_W, edgeKey, layoutDiagram } from "./geometry";
import { renderCard, type GroupContext } from "./parts";

export function SequenceDiagram({ sequence, ctx }: { sequence: SequenceProject; ctx: GroupContext }) {
  const { group } = sequence;
  const diagram = useMemo(() => layoutDiagram(group), [group]);
  const byId = useMemo(() => new Map(group.steps.flatMap((s) => s.nodes).map((n) => [n.id, n])), [group]);
  const { selected, arrows } = ctx.focus;
  const state = (key: string) => (selected === null ? "" : arrows.has(key) ? " seq-arrow--chain" : " seq-arrow--faint");
  // Chain arrows are drawn last so they sit on top.
  const routes = [...diagram.routes].sort((a, b) => Number(arrows.has(a.key)) - Number(arrows.has(b.key)));

  return (
    <div className="seq-diagram" style={{ width: diagram.width }}>
      <div className="seq-colheads" style={{ width: diagram.width }}>
        {diagram.columns.map((c) => (
          <h3 className="seq-colhead" key={c.number} style={{ left: c.x, width: CARD_W }} data-step={c.number}>
            Step {c.number}
          </h3>
        ))}
      </div>
      <div className="seq-canvas" style={{ width: diagram.width, height: diagram.height }}>
        <svg className="seq-arrows" width={diagram.width} height={diagram.height} aria-hidden="true" focusable="false">
          {routes.map((r) => (
            <g key={r.key} className={`seq-arrow${r.long ? " seq-arrow--long" : ""}${state(edgeKey(r))}`} data-edge={r.key}>
              <path className="seq-arrow-line" d={r.d} />
              <path className="seq-arrow-head" d={r.head} />
            </g>
          ))}
        </svg>
        <ul className="seq-nodes">
          {diagram.nodes.map((p) => {
            const node = byId.get(p.id);
            return node ? renderCard(node, ctx, { left: p.x, top: p.y, width: CARD_W, height: CARD_H }) : null;
          })}
        </ul>
      </div>
    </div>
  );
}
