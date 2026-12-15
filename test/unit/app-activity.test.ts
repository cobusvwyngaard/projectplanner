// The Activity view's filters and paging.

import { describe, expect, it } from "vitest";
import type { EventsResponse, RunView } from "../../src/shared/api";
import type { PlannerEvent } from "../../src/shared/types";
import {
  NO_FILTERS,
  PAGE_SIZE,
  appendPage,
  appendRuns,
  dateRangeLabel,
  dayHeading,
  eventsQuery,
  feedEntries,
  feedFrom,
  groupByDay,
  hasFilters,
  personOptionIsSelected,
  personOptions,
  rangeProblem,
  refreshFeed,
} from "../../src/app/lib/activity";
import { T0, event } from "./app-fixtures";

function page(seqs: number[], next: number | null = null, titles: Record<string, string> = {}): EventsResponse {
  return { events: seqs.map((seq) => event({ seq })), runs: [], titles, next };
}

const seqs = (feed: { events: { seq: number }[] }) => feed.events.map((e) => e.seq);

describe("activity filters", () => {
  it("asks for everything by default", () => {
    expect(eventsQuery(NO_FILTERS)).toEqual({ limit: PAGE_SIZE });
    expect(hasFilters(NO_FILTERS)).toBe(false);
  });

  it("turns each filter into its query parameter", () => {
    const filters = { who: "human" as const, userId: "U2", runId: "R1", from: "2026-10-01", to: "2026-10-14" };
    expect(eventsQuery(filters, 40)).toEqual({
      limit: PAGE_SIZE,
      actor: "human",
      user_id: "U2",
      run_id: "R1",
      from: "2026-10-01",
      to: "2026-10-14",
      before: 40,
    });
    expect(hasFilters({ ...NO_FILTERS, who: "claude" })).toBe(true);
  });

  it("refuses a range that ends before it starts", () => {
    expect(rangeProblem({ from: "2026-10-14", to: "2026-10-01" })).toMatch(/start date/);
    expect(rangeProblem({ from: "2026-10-01", to: "2026-10-01" })).toBeNull();
    expect(rangeProblem({ from: "2026-10-01", to: "" })).toBeNull();
  });
});

describe("feed paging", () => {
  it("adds older pages at the end without repeating events", () => {
    const feed = appendPage(feedFrom(page([5, 4, 3], 3)), page([3, 2, 1]));
    expect(seqs(feed)).toEqual([5, 4, 3, 2, 1]);
    expect(feed.next).toBeNull();
  });

  it("puts new events on top and keeps the paging of older pages", () => {
    const loaded = appendPage(feedFrom(page([6, 5], 5)), page([4, 3], 3));
    const fresh = refreshFeed(loaded, page([8, 7, 6], 6, { "note:N1": "Renamed" }));
    expect(seqs(fresh)).toEqual([8, 7, 6, 5, 4, 3]);
    expect(fresh.next).toBe(3);
    expect(fresh.titles["note:N1"]).toBe("Renamed");
  });

  it("starts again when more than a page arrived since the last refresh", () => {
    const fresh = refreshFeed(feedFrom(page([2, 1])), page([90, 89], 89));
    expect(seqs(fresh)).toEqual([90, 89]);
    expect(fresh.next).toBe(89);
  });

  it("fills an empty feed from the refresh", () => {
    const fresh = refreshFeed(feedFrom(page([])), page([2, 1], 1));
    expect(seqs(fresh)).toEqual([2, 1]);
    expect(fresh.next).toBe(1);
  });
});

describe("appendRuns", () => {
  const run = (id: string, started_at: string): RunView => ({
    id,
    user_id: "U1",
    intent: `Run ${id}`,
    summary: null,
    started_at,
    finished_at: null,
    event_count: 0,
    capture_ids: [],
  });

  it("keeps runs newest first and updates runs already shown", () => {
    const shown = [run("R2", "2026-10-14T08:00:00.000Z"), run("R1", T0)];
    const updated = { ...run("R2", "2026-10-14T08:00:00.000Z"), summary: "Done" };
    const merged = appendRuns(shown, [updated, run("R0", "2026-10-13T08:00:00.000Z")]);
    expect(merged.map((r) => r.id)).toEqual(["R2", "R1", "R0"]);
    expect(merged[0]?.summary).toBe("Done");
  });
});

describe("who is shown", () => {
  const users = [{ id: "U1" }, { id: "U2" }];

  it("offers Everyone, each person and Claude when there are four options or fewer", () => {
    const options = personOptions(users);
    expect(options?.map((o) => o.id)).toEqual(["everyone", "U1", "U2", "claude"]);
    expect(options?.map((o) => [o.who, o.userId])).toEqual([["all", null], ["human", "U1"], ["human", "U2"], ["claude", null]]);
  });

  it("hands over to the Person select when there would be more than four", () => {
    expect(personOptions([...users, { id: "U3" }])).toBeNull();
    expect(personOptions([])).toHaveLength(2);
  });

  it("marks the option that matches the filters", () => {
    const [everyone, one] = personOptions(users) ?? [];
    if (!everyone || !one) throw new Error("No options.");
    expect(personOptionIsSelected(everyone, NO_FILTERS)).toBe(true);
    expect(personOptionIsSelected(one, NO_FILTERS)).toBe(false);
    expect(personOptionIsSelected(one, { who: "human", userId: "U1" })).toBe(true);
  });

  it("names the date range", () => {
    expect(dateRangeLabel(NO_FILTERS, "2026-12-15")).toBe("All dates");
    expect(dateRangeLabel({ from: "2026-12-09", to: "2026-12-15" }, "2026-12-15")).toBe("Last 7 days");
    expect(dateRangeLabel({ from: "2026-10-01", to: "2026-10-14" }, "2026-12-15")).toBe("1 Oct 2026 to 14 Oct 2026");
    expect(dateRangeLabel({ from: "2026-10-01", to: "" }, "2026-12-15")).toBe("From 1 Oct 2026");
    expect(dateRangeLabel({ from: "", to: "2026-10-14" }, "2026-12-15")).toBe("Until 14 Oct 2026");
  });
});

describe("feed rows", () => {
  const move = (seq: number, id: string, over: Partial<PlannerEvent> = {}): PlannerEvent =>
    event({
      seq,
      entity_type: "task",
      entity_id: id,
      before: { x: 10, y: 10 },
      after: { x: 20, y: 30 },
      ts: `2026-12-14T08:${String(60 - seq).padStart(2, "0")}:00.000Z`,
      ...over,
    });

  it("collapses moves of several cards by one person in a row", () => {
    const entries = feedEntries([move(5, "T1"), move(4, "T2"), move(3, "T3")]);
    expect(entries).toHaveLength(1);
    const [entry] = entries;
    expect(entry?.kind).toBe("moves");
    if (entry?.kind !== "moves") throw new Error("Not a moves row.");
    expect(entry.events.map((e) => e.seq)).toEqual([5, 4, 3]);
    expect(entry.cards.map((c) => c.id)).toEqual(["T1", "T2", "T3"]);
  });

  it("leaves repeated moves of one card as they are", () => {
    expect(feedEntries([move(5, "T1"), move(4, "T1")]).map((e) => e.kind)).toEqual(["event", "event"]);
  });

  it("does not join moves by different people, far apart in time, or with another change between", () => {
    const other = move(4, "T2", { actor_user_id: "U2" });
    expect(feedEntries([move(5, "T1"), other]).map((e) => e.kind)).toEqual(["event", "event"]);
    const late = move(4, "T2", { ts: "2026-12-14T07:00:00.000Z" });
    expect(feedEntries([move(5, "T1"), late]).map((e) => e.kind)).toEqual(["event", "event"]);
    const rename = event({ seq: 4, entity_type: "task", entity_id: "T9", before: { title: "A" }, after: { title: "B" } });
    expect(feedEntries([move(6, "T1"), rename, move(3, "T2")]).map((e) => e.kind)).toEqual(["event", "event", "event"]);
  });

  it("does not collapse placing a card on the board or taking it off", () => {
    const placed = move(5, "T1", { before: { x: null, y: null }, after: { x: 1, y: 2 } });
    const taken = move(4, "T2", { before: { x: 1, y: 2 }, after: { x: null, y: null } });
    expect(feedEntries([placed, taken]).map((e) => e.kind)).toEqual(["event", "event"]);
  });

  it("puts each local day under its own heading", () => {
    const a = event({ seq: 3, ts: "2026-12-15T10:00:00.000Z" });
    const b = event({ seq: 2, ts: "2026-12-15T09:00:00.000Z" });
    const c = event({ seq: 1, ts: "2026-12-13T14:00:00.000Z" });
    const groups = groupByDay(feedEntries([a, b, c]), "2026-12-15");
    expect(groups.map((g) => [g.heading, g.entries.length])).toEqual([["Today", 2], ["Sunday 13 Dec", 1]]);
  });

  it("reads days as Today, Yesterday and a weekday with the date", () => {
    expect(dayHeading("2026-12-15", "2026-12-15")).toBe("Today");
    expect(dayHeading("2026-12-14", "2026-12-15")).toBe("Yesterday");
    expect(dayHeading("2026-12-13", "2026-12-15")).toBe("Sunday 13 Dec");
    expect(dayHeading("2025-12-24", "2026-12-15")).toBe("Wednesday 24 Dec 2025");
  });
});