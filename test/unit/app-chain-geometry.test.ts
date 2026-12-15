import { describe, expect, it } from "vitest";
import { routeArrow, type Rect } from "../../src/app/lanes/arrowGeometry";
import { cardFocus, type LaneFocus } from "../../src/app/lanes/focus";

const card = (left: number, top: number, width = 200, height = 60): Rect => ({ left, top, right: left + width, bottom: top + height });

describe("routeArrow", () => {
  it("runs from the right edge of a card to the left edge of one in a later lane, through the gap", () => {
    const arrow = routeArrow(card(0, 0), card(224, 100), 0);
    expect(arrow.d).toBe("M200 30H212V130H224");
    expect(arrow.head).toBe("M224 130l-7 -3.5v7z");
  });

  it("is a straight line when the two cards are level", () => {
    expect(routeArrow(card(0, 40), card(224, 40), 0).d).toBe("M200 70H224");
  });

  it("keeps its vertical run inside the gap however many lanes it skips, and nudges arrows that share it", () => {
    const first = routeArrow(card(0, 0), card(700, 100), 0);
    const second = routeArrow(card(0, 0), card(700, 100), 1);
    expect(first.d).toBe("M200 30H212V130H700");
    expect(second.d).toBe("M200 30H216V130H700");
    // The nudge never carries the run into the card it enters.
    expect(routeArrow(card(0, 0), card(224, 100), 2).d).toBe("M200 30H220V130H224");
  });

  it("goes back along the gap into the right edge when the later task sits in an earlier lane", () => {
    const arrow = routeArrow(card(224, 0), card(0, 100), 0);
    expect(arrow.d).toBe("M224 30H212V130H200");
    expect(arrow.head).toBe("M200 130l7 -3.5v7z");
  });

  it("joins two cards of one lane along the left margin and enters the later one's left edge", () => {
    const arrow = routeArrow(card(24, 0), card(24, 100), 0);
    expect(arrow.d).toBe("M24 30H16V130H24");
    expect(arrow.head).toBe("M24 130l-7 -3.5v7z");
    expect(routeArrow(card(24, 100), card(24, 0), 1).d).toBe("M24 130H12V30H24");
  });
});

describe("cardFocus", () => {
  const numbers = new Map([["A", 1], ["B", 2], ["C", 3]]);
  const focus: LaneFocus = { selected: "B", numbers, linked: new Set(["A", "B", "C"]) };

  it("marks the selected task, the rest of its chain with their numbers, and dims everything else", () => {
    expect(cardFocus(focus, "B")).toEqual({ state: "selected", number: 2 });
    expect(cardFocus(focus, "A")).toEqual({ state: "chain", number: 1 });
    expect(cardFocus(focus, "C")).toEqual({ state: "chain", number: 3 });
    expect(cardFocus(focus, "Z")).toEqual({ state: "dim", number: null });
  });

  it("leaves everything plain without a selection", () => {
    expect(cardFocus({ selected: null, numbers: null, linked: new Set(["A"]) }, "A")).toEqual({ state: "plain", number: null });
  });

  it("outlines a task with no chain and dims nothing", () => {
    const alone: LaneFocus = { selected: "Z", numbers: null, linked: new Set() };
    expect(cardFocus(alone, "Z")).toEqual({ state: "selected", number: null });
    expect(cardFocus(alone, "A")).toEqual({ state: "plain", number: null });
  });
});
