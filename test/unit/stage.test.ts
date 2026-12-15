import { describe, expect, it } from "vitest";
import { countOpenPrerequisites, needsRenormalise, rankBetween, taskStage } from "../../src/shared/stage";

const open = { status: "open", doing_at: null } as const;
const started = { status: "open", doing_at: "2026-12-15T08:00:00.000Z" } as const;

describe("taskStage", () => {
  it("is ready when nothing is open in front of it", () => {
    expect(taskStage(open, 0)).toBe("ready");
  });

  it("is waiting with at least one open prerequisite", () => {
    expect(taskStage(open, 1)).toBe("waiting");
    expect(taskStage(open, 3)).toBe("waiting");
  });

  it("is doing once started", () => {
    expect(taskStage(started, 0)).toBe("doing");
  });

  it("is doing, not waiting, when started and still waiting for something", () => {
    expect(taskStage(started, 2)).toBe("doing");
  });

  it("is done whatever else is set", () => {
    expect(taskStage({ status: "done", doing_at: null }, 0)).toBe("done");
    expect(taskStage({ status: "done", doing_at: null }, 2)).toBe("done");
    expect(taskStage({ status: "done", doing_at: "2026-12-15T08:00:00.000Z" }, 2)).toBe("done");
  });

  it("goes back to ready or waiting, not doing, when reopened with doing cleared", () => {
    expect(taskStage({ status: "open", doing_at: null }, 0)).toBe("ready");
    expect(taskStage({ status: "open", doing_at: null }, 1)).toBe("waiting");
  });
});

describe("countOpenPrerequisites", () => {
  it("counts only prerequisites that are neither done nor archived", () => {
    expect(
      countOpenPrerequisites([
        { status: "open", archived_at: null },
        { status: "done", archived_at: null },
        { status: "open", archived_at: "2026-12-01T00:00:00.000Z" },
        { status: "open", archived_at: null },
      ]),
    ).toBe(2);
  });

  it("is zero with no prerequisites", () => {
    expect(countOpenPrerequisites([])).toBe(0);
  });

  it("leaves a task ready when its only prerequisite is archived", () => {
    const count = countOpenPrerequisites([{ status: "open", archived_at: "2026-12-01T00:00:00.000Z" }]);
    expect(taskStage(open, count)).toBe("ready");
  });
});

describe("rankBetween", () => {
  it("takes the midpoint between two neighbours", () => {
    expect(rankBetween(1024, 2048)).toBe(1536);
    expect(rankBetween(-10, 10)).toBe(0);
  });

  it("goes a step after the only neighbour before", () => {
    expect(rankBetween(1024, null)).toBe(2048);
  });

  it("goes a step before the only neighbour after", () => {
    expect(rankBetween(null, 1024)).toBe(0);
  });

  it("starts at 1024 in an empty lane", () => {
    expect(rankBetween(null, null)).toBe(1024);
  });
});

describe("needsRenormalise", () => {
  it("is false for well-spaced ranks, an empty list and a single rank", () => {
    expect(needsRenormalise([1024, 2048, 3072])).toBe(false);
    expect(needsRenormalise([])).toBe(false);
    expect(needsRenormalise([5])).toBe(false);
  });

  it("is true when two neighbours are closer than 1e-6", () => {
    expect(needsRenormalise([1, 1 + 5e-7, 2])).toBe(true);
    expect(needsRenormalise([1, 1])).toBe(true);
  });

  it("is false when the gap is exactly 1e-6 or more", () => {
    expect(needsRenormalise([1, 2])).toBe(false);
    expect(needsRenormalise([0, 1e-6])).toBe(false);
  });
});
