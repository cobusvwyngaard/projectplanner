import { describe, expect, it } from "vitest";
import { neighbourCard, type NavCard } from "../../src/app/lib/laneNav";

const cards: NavCard[] = [
  { id: "W1", stage: "waiting", middle: 40 },
  { id: "R1", stage: "ready", middle: 40 },
  { id: "R2", stage: "ready", middle: 120 },
  { id: "R3", stage: "ready", middle: 200 },
  { id: "D1", stage: "done", middle: 90 },
];

describe("neighbourCard", () => {
  it("moves up and down inside a lane and stops at its ends", () => {
    expect(neighbourCard(cards, "R2", "down")).toBe("R3");
    expect(neighbourCard(cards, "R2", "up")).toBe("R1");
    expect(neighbourCard(cards, "R1", "up")).toBeNull();
    expect(neighbourCard(cards, "R3", "down")).toBeNull();
  });

  it("moves to the nearest card by height in the next lane", () => {
    expect(neighbourCard(cards, "W1", "right")).toBe("R1");
    expect(neighbourCard(cards, "R3", "left")).toBe("W1");
    expect(neighbourCard(cards, "R2", "left")).toBe("W1");
  });

  it("skips an empty lane (Doing) and stops at the last lane", () => {
    expect(neighbourCard(cards, "R1", "right")).toBe("D1");
    expect(neighbourCard(cards, "R3", "right")).toBe("D1");
    expect(neighbourCard(cards, "D1", "left")).toBe("R2");
    expect(neighbourCard(cards, "D1", "right")).toBeNull();
    expect(neighbourCard(cards, "W1", "left")).toBeNull();
  });

  it("answers nothing for a card it does not know", () => {
    expect(neighbourCard(cards, "nobody", "down")).toBeNull();
  });
});
