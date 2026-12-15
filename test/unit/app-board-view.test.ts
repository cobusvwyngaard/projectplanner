import { describe, expect, it } from "vitest";
import { BOARD_VIEWS, parseBoardView } from "../../src/app/lib/boardView";

describe("parseBoardView", () => {
  it("reads the three views", () => {
    expect(parseBoardView("lanes")).toBe("lanes");
    expect(parseBoardView("sequence")).toBe("sequence");
    expect(parseBoardView("map")).toBe("map");
  });

  it("falls back to Lanes for nothing or anything unknown", () => {
    expect(parseBoardView(null)).toBe("lanes");
    expect(parseBoardView("")).toBe("lanes");
    expect(parseBoardView("MAP")).toBe("lanes");
    expect(parseBoardView("nonsense")).toBe("lanes");
  });

  it("lists Lanes first, as the default", () => {
    expect(BOARD_VIEWS.map((v) => v.id)).toEqual(["lanes", "sequence", "map"]);
  });
});
