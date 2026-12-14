// The service worker's push handlers (static/sw.js), run against a fake
// worker scope: what a push shows, and where tapping it goes. The test
// fixture's copy must stay the same file.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";

const ROOT = join(import.meta.dirname, "..", "..");
const ORIGIN = "https://planner.example.com";

interface ShownNotification {
  title: string;
  options: { body: string; tag: string; icon: string; data: { url: string } };
}

interface FakeWindow {
  url: string;
  focus: ReturnType<typeof vi.fn>;
  navigate: ReturnType<typeof vi.fn>;
}

type Listener = (event: unknown) => void;

function load(file = join(ROOT, "static", "sw.js")) {
  const listeners = new Map<string, Listener>();
  const shown: ShownNotification[] = [];
  const windows: FakeWindow[] = [];
  const opened: string[] = [];
  const scope = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, listener: Listener) => listeners.set(type, listener),
    registration: {
      showNotification: async (title: string, options: ShownNotification["options"]) => {
        shown.push({ title, options });
      },
    },
    clients: {
      matchAll: async () => windows,
      openWindow: async (url: string) => {
        opened.push(url);
      },
      claim: async () => undefined,
    },
  };
  new Function("self", readFileSync(file, "utf8"))(scope);

  /** Fire an event and wait for what it passed to waitUntil. */
  async function fire(type: string, event: Record<string, unknown>): Promise<void> {
    let work: Promise<unknown> = Promise.resolve();
    listeners.get(type)?.({ ...event, waitUntil: (p: Promise<unknown>) => (work = p) });
    await work;
  }

  const push = (data: unknown) =>
    fire("push", { data: data === undefined ? null : { json: () => (typeof data === "string" ? JSON.parse(data) : data) } });
  const click = (url: unknown) => {
    const close = vi.fn();
    return { close, done: fire("notificationclick", { notification: { close, data: { url } } }) };
  };
  return { shown, windows, opened, push, click, listeners };
}

function tab(url: string, navigateFails = false): FakeWindow {
  return {
    url,
    focus: vi.fn(async () => undefined),
    navigate: vi.fn(async () => {
      if (navigateFails) throw new TypeError("not controlled");
      return null;
    }),
  };
}

describe("push", () => {
  it("shows the notification from the payload and keeps its path for the tap", async () => {
    const sw = load();
    await sw.push({ title: "Shared Planner", body: "Person 2 added a task: Book plumber", tag: "human-2-task", url: "/board?item=task:01ABC" });
    expect(sw.shown).toEqual([
      {
        title: "Shared Planner",
        options: {
          body: "Person 2 added a task: Book plumber",
          tag: "human-2-task",
          icon: "/icons/icon-192.png",
          data: { url: "/board?item=task:01ABC" },
        },
      },
    ]);
  });

  it("shows a generic message when the payload is missing, not JSON or not the planner's shape", async () => {
    for (const payload of [undefined, "not json {", { title: 5, body: "x" }, { title: "Only a title" }, null]) {
      const sw = load();
      await sw.push(payload);
      expect(sw.shown).toHaveLength(1);
      expect(sw.shown[0]?.title).toBe("Shared Planner");
      expect(sw.shown[0]?.options.body).toBe("Something new in the planner");
      expect(sw.shown[0]?.options.data.url).toBe("/");
    }
  });

  it("never carries an address on another site into the notification", async () => {
    const sw = load();
    await sw.push({ title: "t", body: "b", tag: "x", url: "https://elsewhere.example.org/phish" });
    expect(sw.shown[0]?.options.data.url).toBe("/");
  });
});

describe("notification click", () => {
  it("closes the notification, focuses an open planner tab and navigates it", async () => {
    const sw = load();
    const other = tab("https://elsewhere.example.org/page");
    const mine = tab(`${ORIGIN}/list`);
    sw.windows.push(other, mine);
    const click = sw.click("/inbox");
    await click.done;
    expect(click.close).toHaveBeenCalled();
    expect(mine.focus).toHaveBeenCalled();
    expect(mine.navigate).toHaveBeenCalledWith("/inbox");
    expect(other.focus).not.toHaveBeenCalled();
    expect(sw.opened).toEqual([]);
  });

  it("opens the planner when no tab is open, or the tab cannot be navigated", async () => {
    const closed = load();
    await closed.click("/board?item=task:01ABC").done;
    expect(closed.opened).toEqual(["/board?item=task:01ABC"]);

    const stuck = load();
    stuck.windows.push(tab(`${ORIGIN}/board`, true));
    await stuck.click("/inbox").done;
    expect(stuck.opened).toEqual(["/inbox"]);
  });

  it("only ever opens a path on this origin", async () => {
    for (const url of ["https://elsewhere.example.org/phish", "//elsewhere.example.org/x", "javascript:alert(1)", undefined, 42]) {
      const sw = load();
      await sw.click(url).done;
      expect(sw.opened.length === 1 ? sw.opened[0] : null, String(url)).toBe("/");
    }
  });
});

describe("the fixture copy", () => {
  it("is the same file as static/sw.js", () => {
    expect(readFileSync(join(ROOT, "test", "fixtures", "client", "sw.js"), "utf8")).toBe(
      readFileSync(join(ROOT, "static", "sw.js"), "utf8"),
    );
  });
});
