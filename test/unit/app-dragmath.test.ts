import { describe, expect, it } from "vitest";
import {
  EDGE_ZONE,
  HOLD_SLOP,
  SCROLL_MAX,
  SCROLL_ZONE,
  WAITING_HINT,
  autoScrollSpeed,
  boxAt,
  dropIndex,
  edgeStep,
  laneRule,
  movedBeyond,
  planDrop,
  positionText,
} from "../../src/app/lib/dragMath";
import { planPlacement } from "../../src/app/lib/lanes";
import { RANK_STEP } from "../../src/shared/stage";

const t = (id: string, rank: number | null) => ({ id, rank });

describe("dropIndex", () => {
  it("counts the cards whose middle is above the pointer", () => {
    const middles = [50, 150, 250];
    expect(dropIndex(middles, 10)).toBe(0);
    expect(dropIndex(middles, 100)).toBe(1);
    expect(dropIndex(middles, 200)).toBe(2);
    expect(dropIndex(middles, 900)).toBe(3);
  });

  it("is 0 for an empty lane", () => {
    expect(dropIndex([], 120)).toBe(0);
  });
});

describe("planDrop ranks", () => {
  const others = [t("a", 1000), t("b", 2000), t("c", 3000)];
  const moved = t("m", 9000);

  it("puts a card between two neighbours at the midpoint", () => {
    const plan = planDrop("ready", "ready", moved, others, 1, 3);
    expect(plan?.ranks).toEqual([{ id: "m", rank: 1500, previous: 9000 }]);
  });

  it("puts a card at the top a step before the first", () => {
    const plan = planDrop("ready", "ready", moved, others, 0, 3);
    expect(plan?.ranks).toEqual([{ id: "m", rank: 1000 - RANK_STEP, previous: 9000 }]);
  });

  it("puts a card at the bottom a step after the last", () => {
    const plan = planDrop("ready", "ready", t("m", 0), others, 3, 0);
    expect(plan?.ranks).toEqual([{ id: "m", rank: 3000 + RANK_STEP, previous: 0 }]);
  });

  it("gives the first rank in an empty lane", () => {
    const plan = planDrop("ready", "doing", t("m", null), [], 0, 0);
    expect(plan?.ranks).toEqual([{ id: "m", rank: RANK_STEP, previous: null }]);
  });

  it("ranks unranked cards above the drop first, so they cannot jump ahead", () => {
    const plan = planDrop("ready", "ready", t("m", null), [t("a", null), t("b", null)], 2, 0);
    expect(plan?.ranks).toEqual([
      { id: "a", rank: RANK_STEP, previous: null },
      { id: "b", rank: 2 * RANK_STEP, previous: null },
      { id: "m", rank: 3 * RANK_STEP, previous: null },
    ]);
  });

  it("clamps an index past the end", () => {
    expect(planDrop("ready", "doing", moved, others, 99, 0)?.ranks).toEqual([{ id: "m", rank: 3000 + RANK_STEP, previous: 9000 }]);
  });

  it("renumbers the lane only when two ranks have worn too close together", () => {
    const close = [t("a", 1), t("b", 1 + 1e-7)];
    const ranks = planPlacement(close, t("m", null), 1).map((c) => [c.id, c.rank]);
    expect(ranks).toEqual([
      ["a", RANK_STEP * 1],
      ["m", RANK_STEP * 2],
      ["b", RANK_STEP * 3],
    ]);
    expect(planPlacement([t("a", 1), t("b", 2)], t("m", null), 1)).toHaveLength(1);
  });

  it("is nothing to do when the card is dropped where it was", () => {
    expect(planDrop("ready", "ready", t("m", 5), others, 2, 2)).toBeNull();
  });
});

describe("laneRule", () => {
  it("starts a card dropped on Doing, from Ready or Waiting", () => {
    expect(laneRule("ready", "doing")).toEqual({ kind: "start" });
    expect(laneRule("waiting", "doing")).toEqual({ kind: "start" });
  });

  it("stops a card dropped from Doing on Ready", () => {
    expect(laneRule("doing", "ready")).toEqual({ kind: "stop" });
  });

  it("finishes a card dropped on Done, from any open lane", () => {
    for (const from of ["waiting", "ready", "doing"] as const) expect(laneRule(from, "done")).toEqual({ kind: "finish" });
  });

  it("refuses Waiting, with the hint, because it is worked out", () => {
    for (const from of ["ready", "doing"] as const) expect(laneRule(from, "waiting")).toEqual({ kind: "refuse", hint: WAITING_HINT });
  });

  it("keeps a waiting card in Waiting rather than pretending it is ready", () => {
    expect(laneRule("waiting", "ready").kind).toBe("refuse");
  });

  it("reorders inside a lane, and leaves done cards alone", () => {
    for (const lane of ["waiting", "ready", "doing"] as const) expect(laneRule(lane, lane)).toEqual({ kind: "stay" });
    expect(laneRule("done", "ready").kind).toBe("refuse");
  });

  it("plans only the stage change when a card is dropped on Done or refused", () => {
    expect(planDrop("ready", "done", t("m", null), [], 0, 0)).toEqual({ rule: { kind: "finish" }, ranks: [] });
    expect(planDrop("ready", "waiting", t("m", null), [], 0, 0)?.ranks).toEqual([]);
  });
});

describe("autoScrollSpeed", () => {
  it("is 0 away from the edges", () => {
    expect(autoScrollSpeed(300, 0, 600)).toBe(0);
  });

  it("scrolls up near the top, faster the closer to the edge", () => {
    const near = autoScrollSpeed(SCROLL_ZONE - 10, 0, 600);
    const edge = autoScrollSpeed(0, 0, 600);
    expect(near).toBeLessThan(0);
    expect(edge).toBe(-SCROLL_MAX);
    expect(Math.abs(edge)).toBeGreaterThan(Math.abs(near));
  });

  it("scrolls down near the bottom, and at full speed past the edge", () => {
    expect(autoScrollSpeed(600 - SCROLL_ZONE + 10, 0, 600)).toBeGreaterThan(0);
    expect(autoScrollSpeed(700, 0, 600)).toBe(SCROLL_MAX);
  });

  it("does not scroll a box too short to have a middle", () => {
    expect(autoScrollSpeed(10, 0, SCROLL_ZONE)).toBe(0);
  });
});

describe("the small helpers", () => {
  it("finds the box a point is in, with slack", () => {
    const items = [
      { id: 1, box: { left: 0, top: 0, right: 100, bottom: 100 } },
      { id: 2, box: { left: 110, top: 0, right: 210, bottom: 100 } },
    ];
    expect(boxAt(items, 50, 50)?.id).toBe(1);
    expect(boxAt(items, 105, 50)).toBeNull();
    expect(boxAt(items, 105, 50, 10)?.id).toBe(1);
    expect(boxAt(items, 500, 50, 10)).toBeNull();
  });

  it("tells a scroll from a hold by how far the finger moved", () => {
    expect(movedBeyond(3, 4, HOLD_SLOP)).toBe(false);
    expect(movedBeyond(0, HOLD_SLOP + 1, HOLD_SLOP)).toBe(true);
  });

  it("steps along the lanes at the screen edges", () => {
    expect(edgeStep(EDGE_ZONE - 1, 390)).toBe(-1);
    expect(edgeStep(390 - EDGE_ZONE + 1, 390)).toBe(1);
    expect(edgeStep(195, 390)).toBe(0);
  });

  it("says where the card is, for a screen reader", () => {
    expect(positionText("Ready", 1)).toBe("Now in Ready, position 2.");
  });
});
