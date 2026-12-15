import { describe, expect, it } from "vitest";
import { CARD_H, CARD_W, GAP_X, edgeKey, layoutDiagram } from "../../src/app/sequence/geometry";
import { sequenceGroup } from "../../src/app/lib/sequence";
import type { Link } from "../../src/shared/types";
import { link, task } from "./app-fixtures";

function dep(before: string, after: string): Link {
  return link({ id: `${before}-${after}`, a_type: "task", a_id: before, b_type: "task", b_id: after, direction: "a_to_b" });
}

const layout = (ids: string[], links: Link[]) => layoutDiagram(sequenceGroup(ids.map((id) => task({ id })), links));

describe("layoutDiagram", () => {
  it("puts each step in its own column, left to right, with a gap between", () => {
    const d = layout(["A", "B", "C"], [dep("A", "B"), dep("B", "C")]);
    const xs = d.nodes.map((n) => n.x);
    expect(xs[1]).toBe((xs[0] ?? 0) + CARD_W + GAP_X);
    expect(xs[2]).toBe((xs[1] ?? 0) + CARD_W + GAP_X);
    expect(d.columns.map((c) => c.number)).toEqual([1, 2, 3]);
  });

  it("stacks the cards of one step and never overlaps them", () => {
    const d = layout(["A", "B", "C"], [dep("A", "B"), dep("A", "C")]);
    const [b, c] = d.nodes.filter((n) => n.id !== "A");
    expect(b?.x).toBe(c?.x);
    expect(Math.abs((b?.y ?? 0) - (c?.y ?? 0))).toBeGreaterThanOrEqual(CARD_H);
  });

  it("draws a short arrow in the gap, with a head at the target's left edge", () => {
    const d = layout(["A", "B"], [dep("A", "B")]);
    const route = d.routes[0];
    const b = d.nodes.find((n) => n.id === "B");
    expect(route?.key).toBe(edgeKey({ from: "A", to: "B" }));
    expect(route?.long).toBe(false);
    expect(route?.d.endsWith(`H${b?.x}`)).toBe(true);
    expect(route?.head.startsWith(`M${b?.x} `)).toBe(true);
  });

  it("routes a long arrow along a channel above or below the cards", () => {
    const d = layout(["A", "B", "C"], [dep("A", "B"), dep("B", "C"), dep("A", "C")]);
    const long = d.routes.find((r) => r.long);
    const cardTop = Math.min(...d.nodes.map((n) => n.y));
    const cardBottom = Math.max(...d.nodes.map((n) => n.y + CARD_H));
    const channel = Number(/V(-?[\d.]+)H/.exec(long?.d ?? "")?.[1]);
    expect(channel < cardTop || channel > cardBottom).toBe(true);
    expect(d.height).toBeGreaterThan(cardBottom);
  });
});
