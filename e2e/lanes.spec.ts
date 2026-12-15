// The Lanes board, phone first: a 390 px screen with touch, then a wide screen.
// Each test works in its own made-up projects (the project filter in the
// address isolates its tasks from the rest of the shared test database).

import { expect, test, type Page } from "@playwright/test";
import type { MutationResponse } from "../src/shared/api";
import type { NoteView, Project, TaskView } from "../src/shared/types";
import { PERSON_1, PERSON_2, api, mapPath, signedInPage, unique } from "./helpers";

const SHOTS = "test-results/lanes-shots";
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 } as const;
const DESKTOP = { viewport: { width: 1440, height: 900 } } as const;

async function newProject(page: Page, name: string): Promise<Project> {
  return (await api<MutationResponse<Project>>(page, "POST", "/api/projects", { name, colour_hex: "#0f766e" })).row;
}

async function newTask(page: Page, title: string, extra: Record<string, unknown> = {}): Promise<TaskView> {
  return (await api<MutationResponse<TaskView>>(page, "POST", "/api/tasks", { title, ...extra })).row;
}

interface Seed {
  project: Project;
  other: Project;
  ready: [TaskView, TaskView];
  prerequisite: TaskView;
  waiter: TaskView;
  doing: TaskView;
  done: TaskView;
  elsewhere: TaskView;
}

/** One project with a task in every lane, and a second project with one ready task. */
async function seed(page: Page): Promise<Seed> {
  const project = await newProject(page, unique("Wedding"));
  const other = await newProject(page, unique("Garden"));
  const inProject = (title: string, extra: Record<string, unknown> = {}) => newTask(page, unique(title), { project_id: project.id, ...extra });
  const ready: [TaskView, TaskView] = [await inProject("Book flowers", { assignee_id: PERSON_1 }), await inProject("Order cake", { assignee_id: PERSON_2 })];
  const prerequisite = await inProject("Choose venue");
  const waiter = await inProject("Send invitations");
  await api(page, "POST", "/api/links", { depends: { before: { type: "task", id: prerequisite.id }, after: { type: "task", id: waiter.id } } });
  const doing = await inProject("Hire a band");
  await api(page, "PATCH", `/api/tasks/${doing.id}`, { doing: true });
  const done = await inProject("Pick the date");
  await api(page, "POST", `/api/tasks/${done.id}/complete`);
  const elsewhere = await newTask(page, unique("Plant roses"), { project_id: other.id });
  return { project, other, ready, prerequisite, waiter, doing, done, elsewhere };
}

const lane = (page: Page, stage: string) => page.locator(`[data-lane="${stage}"]`);
const cardIn = (page: Page, stage: string, task: TaskView) => lane(page, stage).locator(`[data-task-id="${task.id}"]`);
const tab = (page: Page, name: string | RegExp) => page.getByRole("tab", { name });
const actionsOf = (page: Page, task: TaskView) => page.getByRole("button", { name: `Actions for “${task.title}”` });
const titlesIn = (page: Page, stage: string) => lane(page, stage).locator(".lane-card-title").allTextContents();

async function openLanes(page: Page, query = ""): Promise<void> {
  await page.goto(`/board${query}`);
  await expect(page.locator(".lanes")).toBeVisible();
}

test.describe("on a phone", () => {
  test("shows the lane tabs with their counts, and the page title says how many are ready", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    await openLanes(page, `?project=${s.project.id}`);
    await expect(tab(page, "Waiting 1")).toBeVisible();
    await expect(tab(page, "Ready 3")).toBeVisible();
    await expect(tab(page, "Doing 1")).toBeVisible();
    await expect(tab(page, "Done 1")).toBeVisible();
    // Each tab has an icon as well as its colour and word.
    await expect(page.locator("[data-lane-tab] svg")).toHaveCount(4);
    // Ready is the lane in view when the board opens.
    await expect(tab(page, "Ready 3")).toHaveAttribute("aria-selected", "true");
    await expect(cardIn(page, "ready", s.ready[0])).toBeInViewport();
    await expect(page.locator(".app-header-note")).toHaveText("3 ready now");
    // Touch targets are at least 44 px.
    for (const handle of [page.locator("[data-lane-tab]").first(), actionsOf(page, s.ready[0]), page.getByRole("button", { name: "Filter" })]) {
      const box = await handle.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(43.5);
      expect(box?.width ?? 0).toBeGreaterThanOrEqual(43.5);
    }
    await context.close();
  });

  test("a tab brings its lane into view, and swiping changes the active tab", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    await openLanes(page, `?project=${s.project.id}`);
    await tab(page, "Doing 1").tap();
    await expect(tab(page, "Doing 1")).toHaveAttribute("aria-selected", "true");
    await expect(cardIn(page, "doing", s.doing)).toBeInViewport();
    await expect(cardIn(page, "ready", s.ready[0])).not.toBeInViewport();

    // A real touch swipe to the left (a finger moving 250 px) shows the next lane, Done.
    // The emulated finger does not trigger the snap at its end, which a phone does; the active tab follows the position.
    const cdp = await context.newCDPSession(page);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 320, y: 500 }] });
    for (let step = 1; step <= 10; step++) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 320 - step * 25, y: 500 }] });
    }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(tab(page, "Done 1")).toHaveAttribute("aria-selected", "true");
    await expect(cardIn(page, "done", s.done)).toBeInViewport();
    await context.close();
  });

  test("a task moves from Ready to Doing through its menu and is still in Doing after a reload", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    const url = `?project=${s.project.id}`;
    await openLanes(page, url);
    const task = s.ready[0];
    await actionsOf(page, task).tap();
    await expect(page.getByRole("menu")).toBeVisible();
    await page.getByRole("menuitem", { name: "Start" }).tap();
    await expect(cardIn(page, "ready", task)).toHaveCount(0);
    await expect(page.locator(".toast").filter({ hasText: "Started" })).toContainText("Undo");
    await tab(page, "Doing 2").tap();
    await expect(cardIn(page, "doing", task)).toBeVisible();

    await page.reload();
    await expect(page.locator(".lanes")).toBeVisible();
    await tab(page, "Doing 2").tap();
    await expect(cardIn(page, "doing", task)).toBeVisible();
    await expect(cardIn(page, "ready", task)).toHaveCount(0);

    // Back to Ready from the menu; Undo is on the toast.
    await actionsOf(page, task).tap();
    await page.getByRole("menuitem", { name: "Back to Ready" }).tap();
    await expect(cardIn(page, "doing", task)).toHaveCount(0);
    await page.locator(".toast").getByRole("button", { name: "Undo" }).tap();
    await expect(cardIn(page, "doing", task)).toBeVisible();
    await context.close();
  });

  test("the checkbox ticks a task off into Done and reopens it", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    await openLanes(page, `?project=${s.project.id}`);
    const task = s.ready[1];
    await page.getByRole("checkbox", { name: `Tick off “${task.title}”` }).tap();
    await expect(tab(page, "Done 2")).toBeVisible();
    await tab(page, "Done 2").tap();
    await expect(cardIn(page, "done", task)).toBeVisible();
    await page.getByRole("checkbox", { name: `Reopen “${task.title}”` }).tap();
    await expect(tab(page, "Done 1")).toBeVisible();
    await tab(page, "Ready 3").tap();
    await expect(cardIn(page, "ready", task)).toBeVisible();
    await context.close();
  });

  test("a waiting task says what it waits for, sits in Waiting, and becomes Ready when its prerequisite is ticked off", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    await openLanes(page, `?project=${s.project.id}`);
    await tab(page, "Waiting 1").tap();
    const waiting = cardIn(page, "waiting", s.waiter);
    await expect(waiting).toBeVisible();
    await expect(waiting.locator(".task-waiting")).toHaveText(`Waiting for "${s.prerequisite.title}"`);
    await expect(waiting).toHaveClass(/lane-card--waiting/);
    await expect(cardIn(page, "ready", s.prerequisite).locator(".needed-for")).toHaveText("Needed for 1");

    await tab(page, "Ready 3").tap();
    await page.getByRole("checkbox", { name: `Tick off “${s.prerequisite.title}”` }).tap();
    await expect(tab(page, "Waiting 0")).toBeVisible();
    await expect(tab(page, "Ready 3")).toBeVisible();
    await expect(cardIn(page, "ready", s.waiter)).toBeVisible();
    await expect(cardIn(page, "ready", s.waiter).locator(".task-waiting")).toHaveCount(0);
    await context.close();
  });

  test("Move up and Move down change the order and it survives a reload", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    const url = `?project=${s.project.id}`;
    await openLanes(page, url);
    const [first, second, third] = [s.ready[0], s.ready[1], s.prerequisite];
    expect(await titlesIn(page, "ready")).toEqual([first.title, second.title, third.title]);

    await actionsOf(page, first).tap();
    await page.getByRole("menuitem", { name: "Move down" }).tap();
    await expect.poll(() => titlesIn(page, "ready")).toEqual([second.title, first.title, third.title]);
    await actionsOf(page, third).tap();
    await page.getByRole("menuitem", { name: "Move up" }).tap();
    await expect.poll(() => titlesIn(page, "ready")).toEqual([second.title, third.title, first.title]);
    await actionsOf(page, first).tap();
    await page.getByRole("menuitem", { name: "Move to top" }).tap();
    await expect.poll(() => titlesIn(page, "ready")).toEqual([first.title, second.title, third.title]);
    await actionsOf(page, third).tap();
    await page.getByRole("menuitem", { name: "Move up" }).tap();
    await expect.poll(() => titlesIn(page, "ready")).toEqual([first.title, third.title, second.title]);

    await page.reload();
    await expect(page.locator(".lanes")).toBeVisible();
    expect(await titlesIn(page, "ready")).toEqual([first.title, third.title, second.title]);
    // The first card has nothing above it to move past.
    await actionsOf(page, first).tap();
    await expect(page.getByRole("menuitem", { name: "Move up" })).toHaveCount(0);
    await expect(page.getByRole("menuitem", { name: "Move to top" })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await context.close();
  });

  test("the person and project filters and Group by project work, and live in the address", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    await openLanes(page);
    await expect(page.locator(".lane-tool-dot")).toHaveCount(0);

    await page.getByRole("button", { name: "Filter" }).tap();
    const sheet = page.getByRole("dialog", { name: "Filter the board" });
    await sheet.getByLabel("Project", { exact: true }).selectOption({ label: s.project.name });
    await expect(page).toHaveURL(new RegExp(`project=${s.project.id}`));
    await sheet.getByLabel("Person").selectOption("mine");
    await expect(page).toHaveURL(/person=mine/);
    await sheet.getByRole("button", { name: "Show the board" }).tap();
    await expect(page.locator(".lane-tool-dot")).toHaveCount(1);
    // Mine in this project: the flowers task only, whatever lane it is in.
    await expect(cardIn(page, "ready", s.ready[0])).toBeVisible();
    await expect(page.locator(".lane-card")).toHaveCount(1);

    await page.reload();
    await expect(page.locator(".lanes")).toBeVisible();
    await expect(page.locator(".lane-card")).toHaveCount(1);

    // Another person, then everyone.
    await page.getByRole("button", { name: "Filter" }).tap();
    await sheet.getByLabel("Person").selectOption(PERSON_2);
    await expect(page).toHaveURL(new RegExp(`person=${PERSON_2}`));
    await expect(cardIn(page, "ready", s.ready[1])).toBeVisible();
    await sheet.getByLabel("Person").selectOption("everyone");
    await expect(page).not.toHaveURL(/person=/);

    // Rows: a heading for the project, then none when grouping is off.
    await sheet.getByRole("button", { name: "Show the board" }).tap();
    // Each lane that has tasks of the project shows the heading: Waiting, Ready, Doing and Done.
    await expect(page.locator(".row-heading")).toHaveCount(4);
    await expect(lane(page, "ready").locator(".row-heading")).toContainText(s.project.name);
    await expect(lane(page, "ready").locator(".row-heading")).toContainText("1 of 6 done");
    await page.getByRole("button", { name: "Filter" }).tap();
    await sheet.getByLabel("Group by project").uncheck();
    await expect(page).toHaveURL(/group=off/);
    await sheet.getByRole("button", { name: "Show the board" }).tap();
    await expect(page.locator(".row-heading")).toHaveCount(0);
    await expect(cardIn(page, "ready", s.ready[0]).locator(".project-chip")).toContainText(s.project.name);

    // No project.
    await page.getByRole("button", { name: "Filter" }).tap();
    await sheet.getByLabel("Project", { exact: true }).selectOption({ label: "No project" });
    await expect(page).toHaveURL(/project=none/);
    await expect(page.locator(`[data-task-id="${s.ready[0].id}"]`)).toHaveCount(0);
    await context.close();
  });

  test("a row can be folded away", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    await openLanes(page, `?project=${s.project.id}`);
    const heading = lane(page, "ready").getByRole("button", { name: new RegExp(s.project.name) });
    await expect(heading).toHaveAttribute("aria-expanded", "true");
    await expect(cardIn(page, "ready", s.ready[0])).toBeVisible();
    await heading.tap();
    await expect(heading).toHaveAttribute("aria-expanded", "false");
    await expect(cardIn(page, "ready", s.ready[0])).toHaveCount(0);
    await heading.tap();
    await expect(cardIn(page, "ready", s.ready[0])).toBeVisible();
    await context.close();
  });

  test("an empty lane says what belongs in it", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    await openLanes(page, `?project=${s.other.id}`);
    await tab(page, /^Waiting/).tap();
    await expect(lane(page, "waiting").locator(".lane-empty")).toContainText("Waiting is worked out from “waits for” links.");
    await tab(page, /^Doing/).tap();
    await expect(lane(page, "doing").locator(".lane-empty")).toContainText("Choose Start");
    await tab(page, /^Done/).tap();
    await expect(lane(page, "done").locator(".lane-empty")).toContainText("last 7 days");
    await context.close();
  });

  test("the Notes drawer lists notes and opens one in the item panel", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    const note = (await api<MutationResponse<NoteView>>(page, "POST", "/api/notes", { title: unique("Menu ideas"), body: "Canapés" })).row;
    await api(page, "POST", "/api/links", { a: { type: "note", id: note.id }, b: { type: "task", id: s.ready[0].id } });
    await openLanes(page, `?project=${s.project.id}`);
    // The linked note shows as a chip on the task's card.
    await expect(cardIn(page, "ready", s.ready[0]).locator(".note-chip")).toContainText("1");

    await page.getByRole("button", { name: "Notes" }).tap();
    const drawer = page.getByRole("dialog", { name: "Notes" });
    const row = drawer.locator(".row").filter({ hasText: note.title });
    await expect(row).toContainText("1 linked task");
    await row.getByRole("button").tap();
    await expect(drawer).toHaveCount(0);
    await expect(page.locator(".panel")).toBeVisible();
    await expect(page.locator(".panel").getByLabel("Title")).toHaveValue(note.title);
    await context.close();
  });

  test("tapping a card opens the item panel", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    await openLanes(page, `?project=${s.project.id}`);
    await cardIn(page, "ready", s.ready[0]).locator(".lane-card-main").tap();
    await expect(page).toHaveURL(new RegExp(`item=task(:|%3A)${s.ready[0].id}`));
    await expect(page.locator(".panel")).toBeVisible();
    await context.close();
  });

  test("the view switcher opens the Map, Sequence and back, and an unknown view is Lanes", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    await openLanes(page);
    const switcher = page.getByRole("group", { name: "Board view" });
    await expect(switcher.getByRole("button", { name: "Lanes" })).toHaveAttribute("aria-pressed", "true");
    await switcher.getByRole("button", { name: "Map" }).tap();
    await expect(page).toHaveURL(/view=map/);
    await expect(page.locator(".react-flow__pane")).toBeVisible();
    await switcher.getByRole("button", { name: "Sequence" }).tap();
    await expect(page).toHaveURL(/view=sequence/);
    await expect(page.getByRole("heading", { name: "Sequence is coming soon" })).toBeVisible();
    await page.getByRole("link", { name: "Back to Lanes" }).tap();
    await expect(page.locator(".lanes")).toBeVisible();
    await expect(page).not.toHaveURL(/view=/);

    await page.goto("/board?view=nonsense");
    await expect(page.locator(".lanes")).toBeVisible();
    await page.goto(mapPath());
    await expect(page.locator(".react-flow__pane")).toBeVisible();
    await context.close();
  });
});

test.describe("on a wide screen", () => {
  test("shows four lanes side by side with the same cards", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, DESKTOP);
    const s = await seed(page);
    await openLanes(page, `?project=${s.project.id}`);
    for (const stage of ["waiting", "ready", "doing", "done"]) await expect(lane(page, stage)).toBeInViewport({ ratio: 0.99 });
    await expect(page.locator(".lane-tabs")).toHaveCount(0);
    await expect(lane(page, "waiting").getByRole("heading", { name: "Waiting", level: 2 })).toBeVisible();
    await expect(cardIn(page, "waiting", s.waiter).locator(".task-waiting")).toHaveText(`Waiting for "${s.prerequisite.title}"`);
    await expect(cardIn(page, "doing", s.doing)).toBeVisible();
    await expect(cardIn(page, "done", s.done)).toBeVisible();
    await expect(page.locator(".app-header-note")).toHaveText("3 ready now");
    // The filters are in the header, not in a sheet.
    await expect(page.getByLabel("Person", { exact: true })).toBeVisible();
    await expect(page.getByLabel("Project", { exact: true })).toHaveValue(s.project.id);
    await context.close();
  });

  test("a task moves to Doing and down the lane with the keyboard-friendly menu", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, DESKTOP);
    const s = await seed(page);
    await openLanes(page, `?project=${s.project.id}`);
    const task = s.ready[0];
    const trigger = actionsOf(page, task);
    await trigger.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menuitem", { name: "Start" })).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("menuitem", { name: "Done" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(trigger).toBeFocused();

    await trigger.click();
    await page.getByRole("menuitem", { name: "Start" }).click();
    await expect(cardIn(page, "doing", task)).toBeVisible();
    await expect(cardIn(page, "ready", task)).toHaveCount(0);

    const second = s.ready[1];
    await actionsOf(page, second).click();
    await page.getByRole("menuitem", { name: "Move down" }).click();
    await expect.poll(() => titlesIn(page, "ready")).toEqual([s.prerequisite.title, second.title]);
    await context.close();
  });

  test("the project filter and Group by project live in the address", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, DESKTOP);
    const s = await seed(page);
    await openLanes(page);
    await page.getByLabel("Project", { exact: true }).selectOption({ label: s.other.name });
    await expect(page).toHaveURL(new RegExp(`project=${s.other.id}`));
    await expect(cardIn(page, "ready", s.elsewhere)).toBeVisible();
    await expect(page.locator(`[data-task-id="${s.ready[0].id}"]`)).toHaveCount(0);
    await page.getByLabel("Group by project").uncheck();
    await expect(page).toHaveURL(/group=off/);
    await expect(page.locator(".row-heading")).toHaveCount(0);
    await context.close();
  });

  test("a board with no tasks offers a Task and a Note", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, DESKTOP);
    await page.route("**/api/bootstrap", async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as { tasks: unknown[]; links: unknown[] };
      await route.fulfill({ response, json: { ...body, tasks: [], links: [] } });
    });
    await page.goto("/board");
    await expect(page.getByRole("heading", { name: "A blank board" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add a task" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Add a note" })).toBeVisible();
    await context.close();
  });
});

for (const scheme of ["light", "dark"] as const) {
  for (const [name, options] of [["phone", PHONE], ["desktop", DESKTOP]] as const) {
    test(`screenshot: Lanes on ${name}, ${scheme}`, async ({ browser }) => {
      const { context, page } = await signedInPage(browser, 1, { ...options, colorScheme: scheme });
      const s = await seed(page);
      const extra = await newTask(page, unique("Write the speeches"), { project_id: s.project.id, due_date: "2026-01-02" });
      await newTask(page, unique("Water the lawn"), { project_id: s.other.id, assignee_id: PERSON_2 });
      await api(page, "PATCH", `/api/tasks/${extra.id}`, { doing: true });
      await openLanes(page, `?project=${s.project.id}`);
      await page.screenshot({ path: `${SHOTS}/${name}-${scheme}-ready.png` });
      if (name === "phone") {
        for (const stage of ["waiting", "doing", "done"]) {
          await page.locator(`[data-lane-tab="${stage}"]`).tap();
          await expect(page.locator(`[data-lane-tab="${stage}"]`)).toHaveAttribute("aria-selected", "true");
          await expect(lane(page, stage).locator(".lane-card").first()).toBeInViewport({ ratio: 0.99 });
          await page.screenshot({ path: `${SHOTS}/${name}-${scheme}-${stage}.png` });
        }
      } else {
        await openLanes(page);
        await page.screenshot({ path: `${SHOTS}/${name}-${scheme}-all-projects.png` });
      }
      await context.close();
    });
  }
}
