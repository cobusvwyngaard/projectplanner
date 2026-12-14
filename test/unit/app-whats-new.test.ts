// Which "What's new" entries are shown (src/app/lib/whats-new.ts), and a check
// over the hand-written entries themselves (src/shared/whats-new.ts).

import { describe, expect, it } from "vitest";
import { unseenEntries } from "../../src/app/lib/whats-new";
import { isLocalDate } from "../../src/shared/dates";
import { WHATS_NEW, type WhatsNewEntry } from "../../src/shared/whats-new";

function entry(id: string): WhatsNewEntry {
  return { id, date: "2026-01-01", title: id, points: ["A point."] };
}

const LIST = [entry("e5"), entry("e4"), entry("e3"), entry("e2"), entry("e1")];
const ids = (entries: readonly WhatsNewEntry[]) => entries.map((e) => e.id);

describe("unseenEntries", () => {
  it("shows only the newest entry when nothing is stored", () => {
    expect(ids(unseenEntries(LIST, null))).toEqual(["e5"]);
  });

  it("shows nothing when the person is up to date", () => {
    expect(unseenEntries(LIST, "e5")).toEqual([]);
  });

  it("shows the two newer entries, newest first", () => {
    expect(ids(unseenEntries(LIST, "e3"))).toEqual(["e5", "e4"]);
  });

  it("treats an unknown id as never seen", () => {
    expect(ids(unseenEntries(LIST, "gone"))).toEqual(["e5"]);
  });

  it("shows at most three entries by default, and at most the limit when given", () => {
    expect(ids(unseenEntries(LIST, "e1"))).toEqual(["e5", "e4", "e3"]);
    expect(ids(unseenEntries(LIST, "e1", 2))).toEqual(["e5", "e4"]);
  });
});

describe("WHATS_NEW", () => {
  it("has unique ids", () => {
    expect(new Set(WHATS_NEW.map((e) => e.id)).size).toBe(WHATS_NEW.length);
  });

  it("is newest first, with valid dates", () => {
    for (const e of WHATS_NEW) expect(isLocalDate(e.date), e.id).toBe(true);
    const dates = WHATS_NEW.map((e) => e.date);
    expect(dates).toEqual([...dates].sort().reverse());
  });

  it("has 2 to 6 short points per entry, and no empty text", () => {
    for (const e of WHATS_NEW) {
      expect(e.title.trim(), e.id).not.toBe("");
      expect(e.points.length, e.id).toBeGreaterThanOrEqual(2);
      expect(e.points.length, e.id).toBeLessThanOrEqual(6);
      for (const point of e.points) {
        expect(point.trim(), e.id).not.toBe("");
        expect(point.length, point).toBeLessThanOrEqual(200);
      }
    }
  });

  it("names no AI model", () => {
    const text = WHATS_NEW.flatMap((e) => [e.title, ...e.points]).join("\n");
    expect(text).not.toMatch(/\b(claude|anthropic|opus|sonnet|haiku|fable|gpt|openai|gemini|llama)\b/i);
  });
});
