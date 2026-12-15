// Dragging cards in the Lanes board: real touch events through the browser
// (CDP Input.dispatchTouchEvent) on a 390 px phone first, then a mouse and the
// keyboard on a wide screen. This proves the logic in an emulated browser; how
// the hold and the scrolling feel on a real phone still has to be tried by hand.

import { expect, test, type CDPSession, type Locator, type Page } from "@playwright/test";
import type { MutationResponse } from "../src/shared/api";
import type { Project, TaskView } from "../src/shared/types";
import { api, signedInPage, unique } from "./helpers";

const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 } as const;
const DESKTOP = { viewport: { width: 1440, height: 900 } } as const;
/** Where the screenshots of a card in the air go (a folder outside the repository); unset, that test is skipped. */
const SHOTS = process.env.LANES_SHOTS;

interface Seed {
  project: Project;
  /** Three ready tasks, in the order the lane shows them */
  ready: [TaskView, TaskView, TaskView];
  prerequisite: TaskView;
  waiter: TaskView;
  doing: TaskView;
}

async function seed(page: Page): Promise<Seed> {
  const project = (await api<MutationResponse<Project>>(page, "POST", "/api/projects", { name: unique("Wedding"), colour_hex: "#0f766e" })).row;
  const make = async (title: string) => (await api<MutationResponse<TaskView>>(page, "POST", "/api/tasks", { title: unique(title), project_id: project.id })).row;
  const ready: [TaskView, TaskView, TaskView] = [await make("Book flowers"), await make("Order cake"), await make("Pick music")];
  const prerequisite = await make("Choose venue");
  const waiter = await make("Send invitations");
  await api(page, "POST", "/api/links", { depends: { before: { type: "task", id: prerequisite.id }, after: { type: "task", id: waiter.id } } });
  const doing = await make("Hire a band");
  await api(page, "PATCH", `/api/tasks/${doing.id}`, { doing: true });
  return { project, ready, prerequisite, waiter, doing };
}

const lane = (page: Page, stage: string) => page.locator(`[data-lane="${stage}"]`);
const cardIn = (page: Page, stage: string, task: TaskView) => lane(page, stage).locator(`[data-task-id="${task.id}"]`);
const titlesIn = (page: Page, stage: string) => lane(page, stage).locator(".lane-card-title").allTextContents();
const tab = (page: Page, name: string | RegExp) => page.getByRole("tab", { name });
const grab = (card: Locator) => card.locator(".lane-card-main");

interface Point {
  x: number;
  y: number;
}

async function centre(target: Locator): Promise<Point> {
  const box = await target.boundingBox();
  if (!box) throw new Error("not on screen");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** The point just below the last card of a lane, where a card dropped goes to the bottom. */
async function belowLast(page: Page, stage: string): Promise<Point> {
  const last = await lane(page, stage).locator(".lane-card").last().boundingBox();
  if (!last) throw new Error("no card");
  return { x: last.x + last.width / 2, y: last.y + last.height + 12 };
}

/** A finger down at `from`, resting `holdMs`, moving through `path` in small steps, dwelling there, then up. */
async function touchDrag(page: Page, cdp: CDPSession, from: Point, path: Point[], { holdMs = 400, dwellMs = 0, release = true } = {}): Promise<void> {
  const send = (type: "touchStart" | "touchMove" | "touchEnd", point?: Point) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: point ? [point] : [] });
  await send("touchStart", from);
  await page.waitForTimeout(holdMs);
  let at = from;
  for (const next of path) {
    for (let step = 1; step <= 8; step++) {
      await send("touchMove", { x: at.x + ((next.x - at.x) * step) / 8, y: at.y + ((next.y - at.y) * step) / 8 });
      await page.waitForTimeout(16);
    }
    at = next;
  }
  await page.waitForTimeout(dwellMs);
  if (release) await send("touchEnd");
}

async function mouseDrag(page: Page, from: Point, to: Point, { release = true } = {}): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 2, from.y + 8, { steps: 2 });
  await page.mouse.move(to.x, to.y, { steps: 12 });
  if (release) await page.mouse.up();
}

async function open(page: Page, s: Seed): Promise<void> {
  await page.goto(`/board?project=${s.project.id}`);
  await expect(page.locator(".lanes")).toBeVisible();
}

test.describe("dragging by touch on a phone", () => {
  test("holding a card and moving it reorders the lane, and the order survives a reload", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    await open(page, s);
    const cdp = await context.newCDPSession(page);
    const [first, second, third] = s.ready;
    expect(await titlesIn(page, "ready")).toEqual([first.title, second.title, third.title, s.prerequisite.title]);

    const from = await centre(grab(cardIn(page, "ready", first)));
    await touchDrag(page, cdp, from, [await belowLast(page, "ready")], { dwellMs: 200, release: false });
    // While it is held: a clone follows the finger, a gap shows the place and the original is out of the list.
    await expect(page.locator(".lane-card--lifted")).toHaveCount(1);
    await expect(page.locator(".lane-placeholder")).toHaveCount(1);
    await expect(page.locator(`[data-task-id="${first.id}"]`)).toHaveCount(1);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(page.locator(".lane-card--lifted")).toHaveCount(0);
    await expect.poll(() => titlesIn(page, "ready")).toEqual([second.title, third.title, s.prerequisite.title, first.title]);
    // The release did not open the item panel.
    await expect(page.locator(".panel")).toHaveCount(0);

    await page.reload();
    await expect(page.locator(".lanes")).toBeVisible();
    expect(await titlesIn(page, "ready")).toEqual([second.title, third.title, s.prerequisite.title, first.title]);
    await context.close();
  });

  test("a short swipe scrolls as usual and does not pick the card up", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    await open(page, s);
    const cdp = await context.newCDPSession(page);
    const before = await titlesIn(page, "ready");
    const from = await centre(grab(cardIn(page, "ready", s.ready[0])));
    // The finger moves at once (no hold): that is a scroll.
    await touchDrag(page, cdp, from, [{ x: from.x, y: from.y + 150 }], { holdMs: 0 });
    await expect(page.locator(".lane-card--lifted")).toHaveCount(0);
    expect(await titlesIn(page, "ready")).toEqual(before);
    // A hold that then drifts further than 8 px before the 250 ms is also a scroll.
    await touchDrag(page, cdp, from, [{ x: from.x, y: from.y + 30 }], { holdMs: 0 });
    await expect(page.locator(".lane-card--lifted")).toHaveCount(0);
    await context.close();
  });

  test("a card held over the Doing tab switches lane and is dropped in Doing, still there after a reload", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    await open(page, s);
    const cdp = await context.newCDPSession(page);
    const task = s.ready[1];
    const from = await centre(grab(cardIn(page, "ready", task)));
    await touchDrag(page, cdp, from, [await centre(tab(page, /^Doing/))], { dwellMs: 700 });
    await expect(tab(page, "Doing 2")).toHaveAttribute("aria-selected", "true");
    await expect(cardIn(page, "doing", task)).toBeVisible();
    // Dropped on a tab: at the top of that lane.
    expect((await titlesIn(page, "doing"))[0]).toBe(task.title);
    await expect(page.locator(".toast").filter({ hasText: "to Doing" })).toContainText("Undo");

    await page.reload();
    await expect(page.locator(".lanes")).toBeVisible();
    await tab(page, /^Doing/).tap();
    await expect(cardIn(page, "doing", task)).toBeVisible();
    await expect(cardIn(page, "ready", task)).toHaveCount(0);
    await context.close();
  });

  test("Undo on the toast puts a moved card back", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    await open(page, s);
    const cdp = await context.newCDPSession(page);
    const task = s.ready[0];
    await touchDrag(page, cdp, await centre(grab(cardIn(page, "ready", task))), [await centre(tab(page, /^Doing/))], { dwellMs: 200 });
    await expect(tab(page, "Doing 2")).toBeVisible();
    await page.locator(".toast").getByRole("button", { name: "Undo" }).tap();
    await expect(tab(page, "Doing 1")).toBeVisible();
    await tab(page, /^Ready/).tap();
    await expect(cardIn(page, "ready", task)).toBeVisible();
    await context.close();
  });

  test("dropping on the Waiting tab is refused with the hint and the card stays", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    await open(page, s);
    const cdp = await context.newCDPSession(page);
    const task = s.ready[0];
    await touchDrag(page, cdp, await centre(grab(cardIn(page, "ready", task))), [await centre(tab(page, /^Waiting/))], { dwellMs: 200, release: false });
    await expect(page.locator(".lane--refuse .lane-hint")).toContainText("Waiting is worked out from");
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(page.locator(".toast").filter({ hasText: "Waiting is worked out from" })).toBeVisible();
    await expect(cardIn(page, "ready", task)).toBeVisible();
    await expect(tab(page, /^Waiting 1/)).toBeVisible();
    await context.close();
  });

  test("dropping on the Done tab marks the task done", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    await open(page, s);
    const cdp = await context.newCDPSession(page);
    const task = s.ready[2];
    await touchDrag(page, cdp, await centre(grab(cardIn(page, "ready", task))), [await centre(tab(page, /^Done/))], { dwellMs: 700 });
    await expect(tab(page, "Done 1")).toBeVisible();
    await expect(cardIn(page, "done", task)).toBeVisible();
    await page.reload();
    await expect(tab(page, "Done 1")).toBeVisible();
    await context.close();
  });

  test("a card taken outside the lanes and released goes back where it was", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    await open(page, s);
    const cdp = await context.newCDPSession(page);
    const before = await titlesIn(page, "ready");
    await touchDrag(page, cdp, await centre(grab(cardIn(page, "ready", s.ready[0]))), [{ x: 200, y: 20 }], { dwellMs: 100 });
    await expect(page.locator(".lane-card--lifted")).toHaveCount(0);
    expect(await titlesIn(page, "ready")).toEqual(before);
    await expect(page.locator(".toast").filter({ hasText: "Moved" })).toHaveCount(0);
    await context.close();
  });
});

test.describe("dragging with a mouse and the keyboard on a wide screen", () => {
  test("a mouse drag reorders inside a lane with no hold, and a plain click still opens the card", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, DESKTOP);
    const s = await seed(page);
    await open(page, s);
    const [first, second, third] = s.ready;
    await mouseDrag(page, await centre(grab(cardIn(page, "ready", first))), await belowLast(page, "ready"));
    await expect.poll(() => titlesIn(page, "ready")).toEqual([second.title, third.title, s.prerequisite.title, first.title]);
    await page.reload();
    await expect(page.locator(".lanes")).toBeVisible();
    expect(await titlesIn(page, "ready")).toEqual([second.title, third.title, s.prerequisite.title, first.title]);

    await grab(cardIn(page, "ready", second)).click();
    await expect(page.locator(".panel")).toBeVisible();
    await context.close();
  });

  test("a card dropped on another lane changes its stage, and Done marks it done", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, DESKTOP);
    const s = await seed(page);
    await open(page, s);
    const [first, second] = s.ready;
    await mouseDrag(page, await centre(grab(cardIn(page, "ready", first))), await centre(lane(page, "doing").locator(".lane-card").first()));
    await expect(cardIn(page, "doing", first)).toBeVisible();
    await expect(page.locator(".toast").filter({ hasText: "to Doing" })).toContainText("Undo");
    // Back to Ready by dragging it onto the Ready lane.
    await mouseDrag(page, await centre(grab(cardIn(page, "doing", first))), await centre(lane(page, "ready").locator(".lane-card").first()));
    await expect(cardIn(page, "ready", first)).toBeVisible();

    await mouseDrag(page, await centre(grab(cardIn(page, "ready", second))), await centre(lane(page, "done")));
    await expect(cardIn(page, "done", second)).toBeVisible();
    await page.reload();
    await expect(cardIn(page, "done", second)).toBeVisible();
    await context.close();
  });

  test("dropping on Waiting is refused, and Escape cancels a drag in the air", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, DESKTOP);
    const s = await seed(page);
    await open(page, s);
    const task = s.ready[0];
    await mouseDrag(page, await centre(grab(cardIn(page, "ready", task))), await centre(lane(page, "waiting")));
    await expect(page.locator(".toast").filter({ hasText: "Waiting is worked out from" })).toBeVisible();
    await expect(cardIn(page, "ready", task)).toBeVisible();

    await mouseDrag(page, await centre(grab(cardIn(page, "ready", task))), await centre(lane(page, "doing")), { release: false });
    await expect(page.locator(".lane--drop")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(page.locator(".lane-card--lifted")).toHaveCount(0);
    await page.mouse.up();
    await expect(cardIn(page, "ready", task)).toBeVisible();
    await expect(cardIn(page, "doing", task)).toHaveCount(0);
    await context.close();
  });

  test("a card keeps to its own project's row when rows are on", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, DESKTOP);
    const s = await seed(page);
    const other = (await api<MutationResponse<Project>>(page, "POST", "/api/projects", { name: unique("Garden"), colour_hex: "#7c3aed" })).row;
    const roses = (await api<MutationResponse<TaskView>>(page, "POST", "/api/tasks", { title: unique("Plant roses"), project_id: other.id })).row;
    await page.goto("/board");
    await expect(page.locator(".lanes")).toBeVisible();
    // Dropping a Wedding card at the very top of Ready lands it in the Wedding row, never in the Garden row.
    await mouseDrag(page, await centre(grab(cardIn(page, "ready", s.ready[2]))), { x: (await centre(lane(page, "ready"))).x, y: (await lane(page, "ready").boundingBox())?.y ?? 0 });
    await expect(page.locator(`.lane-list[data-row="${s.project.id}"] [data-task-id="${s.ready[2].id}"]`)).toBeVisible();
    await expect(page.locator(`.lane-list[data-row="${other.id}"] [data-task-id="${roses.id}"]`)).toBeVisible();
    await context.close();
  });

  test("the keyboard picks a card up with Space, moves it with the arrows, and Space drops it", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, DESKTOP);
    const s = await seed(page);
    await open(page, s);
    const [first, second, third] = s.ready;
    const card = cardIn(page, "ready", first);
    await card.focus();
    await page.keyboard.press("Space");
    await expect(page.getByRole("status").filter({ hasText: "Picked up" })).toContainText(`Now in Ready, position 1.`);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("status").filter({ hasText: "position 3" })).toBeVisible();
    await page.keyboard.press("Space");
    await expect.poll(() => titlesIn(page, "ready")).toEqual([second.title, third.title, first.title, s.prerequisite.title]);
    await expect(cardIn(page, "ready", first)).toBeFocused();

    // Escape puts it back where it was.
    await page.keyboard.press("Space");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("Escape");
    expect(await titlesIn(page, "ready")).toEqual([second.title, third.title, first.title, s.prerequisite.title]);
    await expect(cardIn(page, "ready", first)).toBeFocused();

    // Right moves it to Doing; Right again would be Done.
    await page.keyboard.press("Space");
    await page.keyboard.press("ArrowRight");
    await page.keyboard.press("Space");
    await expect(cardIn(page, "doing", first)).toBeVisible();
    await expect(cardIn(page, "doing", first)).toBeFocused();

    // Left twice lands on Waiting, which refuses it.
    await page.keyboard.press("Space");
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByRole("status").filter({ hasText: "Waiting is worked out" })).toBeVisible();
    await page.keyboard.press("Space");
    await expect(cardIn(page, "doing", first)).toBeVisible();
    await context.close();
  });

  test("Move up and the other menu items still work next to dragging", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, DESKTOP);
    const s = await seed(page);
    await open(page, s);
    await page.getByRole("button", { name: `Actions for “${s.ready[1].title}”` }).click();
    await page.getByRole("menuitem", { name: "Move to top" }).click();
    await expect.poll(async () => (await titlesIn(page, "ready"))[0]).toBe(s.ready[1].title);
    await context.close();
  });
});

for (const scheme of ["light", "dark"] as const) {
  for (const [name, options] of [["phone", PHONE], ["desktop", DESKTOP]] as const) {
    test(`screenshot: a card in the air on ${name}, ${scheme}`, async ({ browser }) => {
      test.skip(!SHOTS, "set LANES_SHOTS to a folder to take the screenshots");
      const { context, page } = await signedInPage(browser, 1, { ...options, colorScheme: scheme });
      const s = await seed(page);
      await open(page, s);
      if (name === "phone") {
        const cdp = await context.newCDPSession(page);
        await touchDrag(page, cdp, await centre(grab(cardIn(page, "ready", s.ready[0]))), [await centre(tab(page, /^Doing/))], { dwellMs: 700, release: false });
        await page.screenshot({ path: `${SHOTS}/phone-${scheme}-tab.png` });
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      } else {
        await mouseDrag(page, await centre(grab(cardIn(page, "ready", s.ready[0]))), await centre(grab(cardIn(page, "ready", s.ready[2]))), { release: false });
        await page.screenshot({ path: `${SHOTS}/desktop-${scheme}-reorder.png` });
        const doing = await centre(lane(page, "doing"));
        await page.mouse.move(doing.x, doing.y, { steps: 10 });
        await page.screenshot({ path: `${SHOTS}/desktop-${scheme}-lane.png` });
        const waiting = await centre(lane(page, "waiting"));
        await page.mouse.move(waiting.x, waiting.y, { steps: 10 });
        await page.screenshot({ path: `${SHOTS}/desktop-${scheme}-waiting.png` });
        await page.mouse.up();
      }
      await context.close();
    });
  }
}
