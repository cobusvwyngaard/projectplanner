import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { RECENT_KEY, RECENT_LIMIT, RESULT_LIMIT, jumpSearch, recentKeys, recordVisit, rememberVisit, resetRecent, type JumpItems } from "../../src/app/lib/jump";
import { note, task } from "./app-fixtures";

function items(): JumpItems {
  const tasks = [
    task({ id: "T1", title: "Book the venue" }),
    task({ id: "T2", title: "Send invitations" }),
    task({ id: "T3", title: "Rebook the caterer" }),
    task({ id: "T4", title: "Venue deposit", status: "done", done_at: "2026-10-13T08:00:00.000Z" }),
    task({ id: "T5", title: "Old venue", archived_at: "2026-10-12T08:00:00.000Z" }),
  ];
  const notes = [note({ id: "N1", title: "Venue ideas", body: "" }), note({ id: "N2", title: "", body: "Guest list for the venue" })];
  return { tasks: new Map(tasks.map((t) => [t.id, t])), notes: new Map(notes.map((n) => [n.id, n])) };
}

const titles = (list: { title: string }[]) => list.map((e) => e.title);

describe("jumpSearch", () => {
  it("matches words in any order, whatever the case", () => {
    expect(titles(jumpSearch("VENUE book", items(), []).tasks)).toEqual(["Book the venue"]);
    expect(titles(jumpSearch("the  VENUE", items(), []).tasks)).toEqual(["Book the venue"]);
  });

  it("puts titles where every word starts a word first, then the rest, open before done", () => {
    const result = jumpSearch("book", items(), []);
    expect(titles(result.tasks)).toEqual(["Book the venue", "Rebook the caterer"]);
    const venue = jumpSearch("venue", items(), []);
    expect(titles(venue.tasks)).toEqual(["Book the venue", "Venue deposit"]);
  });

  it("groups tasks and notes, and leaves archived items out", () => {
    const result = jumpSearch("venue", items(), []);
    expect(titles(result.notes)).toEqual(["Guest list for the venue", "Venue ideas"]);
    expect(result.tasks.some((e) => e.title === "Old venue")).toBe(false);
    expect(result.tasks.map((e) => e.ref.type)).toEqual(["task", "task"]);
    expect(result.notes.map((e) => e.ref.type)).toEqual(["note", "note"]);
  });

  it("marks done tasks", () => {
    expect(jumpSearch("deposit", items(), []).tasks.map((e) => e.done)).toEqual([true]);
  });

  it("limits each group", () => {
    const many = Array.from({ length: 12 }, (_, i) => task({ id: `M${i}`, title: `Chore ${i}` }));
    const result = jumpSearch("chore", { tasks: new Map(many.map((t) => [t.id, t])), notes: new Map() }, []);
    expect(result.tasks).toHaveLength(RESULT_LIMIT);
  });

  it("lists only the recent items for an empty search, newest first", () => {
    const result = jumpSearch("  ", items(), ["note:N1", "task:T2", "task:T5", "task:Gone", "junk"]);
    expect(titles(result.recent)).toEqual(["Venue ideas", "Send invitations"]);
    expect(result.tasks).toEqual([]);
    expect(result.notes).toEqual([]);
  });

  it("shows matching recent items first and not again below", () => {
    const result = jumpSearch("venue", items(), ["task:T4", "note:N1"]);
    expect(titles(result.recent)).toEqual(["Venue deposit", "Venue ideas"]);
    expect(titles(result.tasks)).toEqual(["Book the venue"]);
    expect(titles(result.notes)).toEqual(["Guest list for the venue"]);
  });

  it("finds nothing when a word is missing", () => {
    expect(jumpSearch("venue zebra", items(), ["task:T1"])).toEqual({ recent: [], tasks: [], notes: [] });
  });
});

describe("rememberVisit", () => {
  it("puts the item first, without repeats, and keeps the last five", () => {
    let keys: string[] = [];
    for (const id of ["1", "2", "3", "4", "5", "6"]) keys = rememberVisit(keys, { type: "task", id });
    expect(keys).toEqual(["task:6", "task:5", "task:4", "task:3", "task:2"]);
    expect(keys).toHaveLength(RECENT_LIMIT);
    expect(rememberVisit(keys, { type: "task", id: "3" })).toEqual(["task:3", "task:6", "task:5", "task:4", "task:2"]);
    expect(rememberVisit(keys, { type: "note", id: "3" })[0]).toBe("note:3");
  });
});

describe("the remembered list", () => {
  const stored = new Map<string, string>();
  const original = Object.getOwnPropertyDescriptor(globalThis, "window");

  beforeEach(() => {
    stored.clear();
    resetRecent();
    const localStorage = { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v) };
    Object.defineProperty(globalThis, "window", { value: { localStorage }, configurable: true });
  });

  afterEach(() => {
    if (original) Object.defineProperty(globalThis, "window", original);
    else Reflect.deleteProperty(globalThis, "window");
    resetRecent();
  });

  it("keeps item keys only, under one key, and reads them back after a reload", () => {
    recordVisit({ type: "task", id: "T1" });
    recordVisit({ type: "note", id: "N1" });
    expect([...stored.keys()]).toEqual([RECENT_KEY]);
    expect(JSON.parse(stored.get(RECENT_KEY) ?? "null")).toEqual(["note:N1", "task:T1"]);
    resetRecent();
    expect(recentKeys()).toEqual(["note:N1", "task:T1"]);
  });

  it("starts empty from text that is not a list of item keys", () => {
    stored.set(RECENT_KEY, JSON.stringify(["Book the venue"]));
    expect(recentKeys()).toEqual([]);
    resetRecent();
    stored.set(RECENT_KEY, "{not json");
    expect(recentKeys()).toEqual([]);
  });

  it("works in memory when storage is not available", () => {
    Object.defineProperty(globalThis, "window", { value: {}, configurable: true });
    resetRecent();
    recordVisit({ type: "task", id: "T9" });
    expect(recentKeys()).toEqual(["task:T9"]);
  });
});
