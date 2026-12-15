// Chains and navigation on the Lanes board (docs/board-redesign.md sections 2.5
// and 2.7): the chain of a selected task, the phone's Chain sheet, Jump with its
// recents, Show in Map, the keyboard and the Ready now filter. Phone first (390 px,
// touch), then a wide screen. Each test works in its own made-up project.

import { mkdirSync } from "node:fs";
import { expect, test, type Locator, type Page } from "@playwright/test";
import type { MutationResponse } from "../src/shared/api";
import type { NoteView, Project, TaskView } from "../src/shared/types";
import { api, signedInPage, unique } from "./helpers";

const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 } as const;
const DESKTOP = { viewport: { width: 1440, height: 900 } } as const;

async function newProject(page: Page, name: string): Promise<Project> {
  return (await api<MutationResponse<Project>>(page, "POST", "/api/projects", { name, colour_hex: "#0f766e" })).row;
}

interface Seed {
  project: Project;
  /** One word in every title, so a search finds only this test's items in the shared database */
  tag: string;
  /** The chain, in order: done, doing, waiting, waiting */
  a: TaskView;
  b: TaskView;
  c: TaskView;
  d: TaskView;
  /** Ready, with no dependency */
  bystander: TaskView;
  note: NoteView;
}

/** A chain A, B, C, D (done, doing, waiting, waiting), a bystander that is ready, and a note. */
async function seed(page: Page): Promise<Seed> {
  const project = await newProject(page, unique("Reunion"));
  const tag = `t${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
  const make = async (title: string): Promise<TaskView> =>
    (await api<MutationResponse<TaskView>>(page, "POST", "/api/tasks", { title: `${title} ${tag}`, project_id: project.id })).row;
  const [a, b, c, d, bystander] = [await make("Book the hall"), await make("Send invitations"), await make("Print programmes"), await make("Set out chairs"), await make("Buy balloons")];
  const depends = (before: TaskView, after: TaskView) =>
    api(page, "POST", "/api/links", { depends: { before: { type: "task", id: before.id }, after: { type: "task", id: after.id } } });
  await depends(a, b);
  await depends(b, c);
  await depends(c, d);
  await api(page, "POST", `/api/tasks/${a.id}/complete`);
  await api(page, "PATCH", `/api/tasks/${b.id}`, { doing: true });
  const note = (await api<MutationResponse<NoteView>>(page, "POST", "/api/notes", { title: `Hall seating ideas ${tag}`, body: "Round tables" })).row;
  return { project, tag, a, b, c, d, bystander, note };
}

const lane = (page: Page, stage: string) => page.locator(`[data-lane="${stage}"]`);
const card = (page: Page, task: TaskView) => page.locator(`.lane-card[data-task-id="${task.id}"]`);
const tab = (page: Page, name: string | RegExp) => page.getByRole("tab", { name });
const actionsOf = (page: Page, task: TaskView) => page.getByRole("button", { name: `Actions for “${task.title}”` });
const chainCount = (page: Page, stage: string) => page.locator(`[data-lane-tab="${stage}"] [data-chain-count]`);

async function openLanes(page: Page, query = ""): Promise<void> {
  await page.goto(`/board${query}`);
  await expect(page.locator(".lanes")).toBeVisible();
}

async function showChain(page: Page, task: TaskView, tap: boolean): Promise<void> {
  const trigger = actionsOf(page, task);
  await (tap ? trigger.tap() : trigger.click());
  const item = page.getByRole("menuitem", { name: "Show chain" });
  await (tap ? item.tap() : item.click());
}

/** The item keys Jump remembers (never titles). */
const remembered = (page: Page) => page.evaluate(() => window.localStorage.getItem("planner.jump.recent"));

test.describe("on a phone", () => {
  test("Show chain opens the Chain sheet with the steps in order, and Previous and Next move through them and the lanes", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    await openLanes(page, `?project=${s.project.id}`);
    await tab(page, /^Waiting/).tap();
    await showChain(page, s.c, true);

    const sheet = page.getByRole("dialog", { name: "Chain" });
    await expect(sheet).toBeVisible();
    const steps = sheet.locator(".chain-step");
    await expect(steps).toHaveText([`1 ${s.a.title} · Done`, `2 ${s.b.title} · Doing`, `3 ${s.c.title} · Waiting`, `4 ${s.d.title} · Waiting`]);
    await expect(steps.nth(2)).toHaveAttribute("aria-current", "step");
    await expect(steps.nth(0)).not.toHaveAttribute("aria-current", "step");

    // The lane tabs say how many steps each lane holds, and the cards carry the order.
    await expect(chainCount(page, "waiting")).toHaveText("2");
    await expect(chainCount(page, "ready")).toHaveText("0");
    await expect(chainCount(page, "doing")).toHaveText("1");
    await expect(chainCount(page, "done")).toHaveText("1");
    await expect(card(page, s.c)).toHaveAttribute("data-chain", "selected");
    await expect(card(page, s.d)).toHaveAttribute("data-chain", "chain");
    await expect(card(page, s.d).locator(".lane-step")).toHaveText(/4/);
    await expect(card(page, s.bystander)).toHaveAttribute("data-chain", "dim");
    await expect(card(page, s.bystander)).toBeAttached();

    const next = sheet.getByRole("button", { name: "Next" });
    const previous = sheet.getByRole("button", { name: "Previous" });
    await previous.tap();
    await expect(tab(page, /^Doing/)).toHaveAttribute("aria-selected", "true");
    await expect(steps.nth(1)).toHaveAttribute("aria-current", "step");
    await expect(card(page, s.b)).toHaveAttribute("data-chain", "selected");
    await expect(card(page, s.b)).toBeInViewport();
    await previous.tap();
    await expect(tab(page, /^Done/)).toHaveAttribute("aria-selected", "true");
    await expect(card(page, s.a)).toBeInViewport();
    await expect(previous).toBeDisabled();

    await next.tap();
    await next.tap();
    await next.tap();
    await expect(tab(page, /^Waiting/)).toHaveAttribute("aria-selected", "true");
    await expect(card(page, s.d)).toHaveAttribute("data-chain", "selected");
    await expect(card(page, s.d)).toBeInViewport();
    await expect(next).toBeDisabled();

    // A tap on a step goes to it, and its lane comes into view.
    await steps.nth(0).tap();
    await expect(tab(page, /^Done/)).toHaveAttribute("aria-selected", "true");
    await expect(steps.nth(0)).toHaveAttribute("aria-current", "step");

    // Close keeps the chain (the bar can reopen the steps); Clear removes it.
    await sheet.getByRole("button", { name: "Close" }).tap();
    await expect(sheet).toHaveCount(0);
    await expect(card(page, s.a)).toHaveAttribute("data-chain", "selected");
    const bar = page.getByRole("group", { name: "Chain" });
    await bar.getByRole("button", { name: "Steps" }).tap();
    await expect(sheet).toBeVisible();
    await sheet.getByRole("button", { name: "Close" }).tap();
    await bar.getByRole("button", { name: "Clear" }).tap();
    await expect(page.locator("[data-chain]")).toHaveCount(0);
    await expect(chainCount(page, "waiting")).toHaveCount(0);
    await context.close();
  });

  test("a task with nothing linked is outlined alone, and tapping the background clears it", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    await openLanes(page, `?project=${s.project.id}`);
    await card(page, s.bystander).locator(".lane-card-main").tap();
    await expect(page.locator(".panel")).toBeVisible();
    await page.locator(".panel-close").tap();
    await expect(page.locator(".panel")).toHaveCount(0);
    await expect(card(page, s.bystander)).toHaveAttribute("data-chain", "selected");
    await expect(page.locator('[data-chain="dim"]')).toHaveCount(0);
    await expect(page.getByRole("group", { name: "Chain" })).toContainText("No dependencies");
    await page.getByRole("group", { name: "Chain" }).getByRole("button", { name: "Clear" }).tap();
    await expect(page.locator("[data-chain]")).toHaveCount(0);
    await context.close();
  });

  test("Jump finds a task and a note, lists recents first, and Show in Map centres the canvas on the note", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    await openLanes(page, `?project=${s.project.id}`);
    const jump = page.getByRole("button", { name: "Jump to a task or note" });
    const box = await jump.boundingBox();
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(43.5);
    expect(box?.width ?? 0).toBeGreaterThanOrEqual(43.5);

    await jump.tap();
    const dialog = page.getByRole("dialog", { name: "Jump" });
    const search = dialog.getByLabel("Find a task or note");
    await expect(search).toBeFocused();
    await expect(dialog).toContainText("Type to find a task or a note");

    // Words in any order, any case; results grouped as Tasks and Notes.
    await search.fill(`INVITATIONS send ${s.tag.toUpperCase()}`);
    await expect(dialog.getByRole("region", { name: "Tasks" }).locator(".row-title")).toHaveText([s.b.title]);
    await expect(dialog.getByRole("region", { name: "Notes" })).toHaveCount(0);
    await search.fill(`hall ${s.tag}`);
    await expect(dialog.getByRole("region", { name: "Tasks" }).locator(".row-title")).toHaveText([s.a.title]);
    await expect(dialog.getByRole("region", { name: "Notes" }).locator(".row-title")).toHaveText([s.note.title]);

    // Choosing a task switches to its lane, selects it and opens its panel.
    await search.fill(`invitations ${s.tag}`);
    await dialog.getByRole("button", { name: new RegExp(s.b.title) }).tap();
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`item=task(:|%3A)${s.b.id}`));
    await expect(page.locator(".panel").getByLabel("Title")).toHaveValue(s.b.title);
    await expect(tab(page, /^Doing/)).toHaveAttribute("aria-selected", "true");
    await expect(card(page, s.b)).toHaveAttribute("data-chain", "selected");
    await page.locator(".panel-close").tap();

    // Choosing a note opens it.
    await jump.tap();
    await expect(dialog.getByRole("region", { name: "Recent" }).locator(".row-title")).toHaveText([s.b.title]);
    await dialog.getByLabel("Find a task or note").fill(`seating ${s.tag}`);
    await dialog.getByRole("button", { name: new RegExp(`^${s.note.title}`) }).first().tap();
    await expect(page.locator(".panel").getByLabel("Title")).toHaveValue(s.note.title);
    await page.locator(".panel-close").tap();

    // Recents: the last opened first, and only keys are kept, never titles.
    await jump.tap();
    await expect(dialog.getByRole("region", { name: "Recent" }).locator(".row-title")).toHaveText([s.note.title, s.b.title]);
    expect(await remembered(page)).toBe(JSON.stringify([`note:${s.note.id}`, `task:${s.b.id}`]));
    expect(await remembered(page)).not.toContain(s.note.title);

    // Show in Map on the note.
    await dialog.getByRole("button", { name: `Show in Map: ${s.note.title}` }).first().tap();
    await expect(page).toHaveURL(new RegExp(`view=map&focus=note(:|%3A)${s.note.id}`));
    const node = page.locator(`.react-flow__node[data-id="note:${s.note.id}"]`);
    await expect(node).toBeVisible();
    await expect.poll(async () => centreOffset(page, node)).toBeLessThan(40);
    await expect(node).toHaveClass(/selected/);
    // The parameter is used once, so a reload does not centre again.
    await expect(page).not.toHaveURL(/focus=/);
    await context.close();
  });

  test("a task's menu has Show in Map, and the Notes drawer has it for notes", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    await api(page, "PATCH", `/api/tasks/${s.bystander.id}`, { x: 900, y: 700 });
    await openLanes(page, `?project=${s.project.id}`);
    await actionsOf(page, s.bystander).tap();
    await page.getByRole("menuitem", { name: "Show in Map" }).tap();
    await expect(page).toHaveURL(new RegExp(`view=map&focus=task(:|%3A)${s.bystander.id}`));
    const node = page.locator(`.react-flow__node[data-id="task:${s.bystander.id}"]`);
    await expect(node).toBeVisible();
    await expect.poll(async () => centreOffset(page, node)).toBeLessThan(40);

    await openLanes(page, `?project=${s.project.id}`);
    await page.getByRole("button", { name: "Notes" }).tap();
    await page.getByRole("dialog", { name: "Notes" }).getByRole("button", { name: `Show in Map: ${s.note.title}` }).tap();
    await expect(page).toHaveURL(new RegExp(`view=map&focus=note(:|%3A)${s.note.id}`));
    await expect(page.locator(`.react-flow__node[data-id="note:${s.note.id}"]`)).toBeVisible();
    await context.close();
  });

  test("a task that is still in the Tray cannot be centred and says so", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    await openLanes(page, `?project=${s.project.id}`);
    await actionsOf(page, s.bystander).tap();
    await page.getByRole("menuitem", { name: "Show in Map" }).tap();
    await expect(page.locator(".toast")).toContainText("not on the Map yet");
    await expect(page).not.toHaveURL(/focus=/);
    await context.close();
  });

  test("Nothing is ready says where to look, and Ready now is in the filter sheet", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const project = await newProject(page, unique("Slow week"));
    const first = (await api<MutationResponse<TaskView>>(page, "POST", "/api/tasks", { title: unique("Order stock"), project_id: project.id })).row;
    const second = (await api<MutationResponse<TaskView>>(page, "POST", "/api/tasks", { title: unique("Unpack stock"), project_id: project.id })).row;
    await api(page, "POST", "/api/links", { depends: { before: { type: "task", id: first.id }, after: { type: "task", id: second.id } } });
    await api(page, "PATCH", `/api/tasks/${first.id}`, { doing: true });
    await openLanes(page, `?project=${project.id}`);
    await expect(tab(page, /^Ready 0/)).toHaveAttribute("aria-selected", "true");
    await expect(lane(page, "ready").locator(".lane-empty")).toHaveText("Nothing is ready. Open the Waiting lane to see what is holding things up.");

    await page.getByRole("button", { name: "Filter" }).tap();
    const sheet = page.getByRole("dialog", { name: "Filter the board" });
    const chip = sheet.getByRole("button", { name: /Ready now/ });
    await expect(chip).toHaveAttribute("aria-pressed", "false");
    await chip.tap();
    await expect(page).toHaveURL(/ready=now/);
    await expect(chip).toHaveAttribute("aria-pressed", "true");
    await sheet.getByRole("button", { name: "Show the board" }).tap();
    await expect(tab(page, /^Waiting 0/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Filter (on)" })).toBeVisible();
    await context.close();
  });
});

test.describe("on a wide screen", () => {
  test("selecting a task lights up its chain with arrows, and dims the rest", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, DESKTOP);
    const s = await seed(page);
    await openLanes(page, `?project=${s.project.id}`);
    await expect(page.locator(".chain-arrows")).toHaveCount(0);
    await expect(page.locator("[data-chain]")).toHaveCount(0);

    await card(page, s.c).locator(".lane-card-main").click();
    await expect(page.locator(".panel")).toBeVisible();
    await expect(card(page, s.c)).toHaveAttribute("data-chain", "selected");
    for (const task of [s.a, s.b, s.d]) await expect(card(page, task)).toHaveAttribute("data-chain", "chain");
    await expect(card(page, s.bystander)).toHaveAttribute("data-chain", "dim");
    // Numbers, so the chain is not told by colour alone; dimmed cards stay on the board and usable.
    expect(await page.locator(".lane-step").evaluateAll((els) => els.map((el) => el.getAttribute("data-step")).sort())).toEqual(["1", "2", "3", "4"]);
    await expect(card(page, s.bystander)).toBeVisible();
    await expect(card(page, s.bystander)).toHaveCSS("opacity", "0.4");

    // One arrow for each dependency of the chain: A to B, B to C, C to D.
    await expect(page.locator(".chain-arrows .chain-arrow")).toHaveCount(3);
    // No arrow is drawn when no task is selected, and none for a task without a chain.
    await card(page, s.bystander).locator(".lane-card-main").click();
    await expect(card(page, s.bystander)).toHaveAttribute("data-chain", "selected");
    await expect(page.locator(".chain-arrows")).toHaveCount(0);
    await expect(page.locator('[data-chain="dim"]')).toHaveCount(0);

    // Escape closes the panel first, then clears the selection.
    await page.keyboard.press("Escape");
    await expect(page.locator(".panel")).toHaveCount(0);
    await expect(card(page, s.bystander)).toHaveAttribute("data-chain", "selected");
    await page.keyboard.press("Escape");
    await expect(page.locator("[data-chain]")).toHaveCount(0);

    // The Clear button and a click on the background do the same.
    await showChain(page, s.b, false);
    await expect(page.locator(".chain-arrows .chain-arrow")).toHaveCount(3);
    await page.getByRole("group", { name: "Chain" }).getByRole("button", { name: "Clear" }).click();
    await expect(page.locator("[data-chain]")).toHaveCount(0);
    await showChain(page, s.b, false);
    await expect(card(page, s.b)).toHaveAttribute("data-chain", "selected");
    await lane(page, "ready").locator(".lane-body").click({ position: { x: 20, y: 600 } });
    await expect(page.locator("[data-chain]")).toHaveCount(0);
    await context.close();
  });

  test("the arrows follow the cards when a lane scrolls and when the window changes size", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, { viewport: { width: 1440, height: 900 } });
    const s = await seed(page);
    // Many ready tasks push the Ready lane past the screen so it scrolls.
    for (let i = 0; i < 12; i++) await api(page, "POST", "/api/tasks", { title: unique(`Filler ${i}`), project_id: s.project.id });
    await openLanes(page, `?project=${s.project.id}`);
    await showChain(page, s.c, false);
    const first = page.locator(".chain-arrows .chain-arrow-line").first();
    const before = await first.getAttribute("d");
    await page.setViewportSize({ width: 1100, height: 900 });
    await expect.poll(() => first.getAttribute("d")).not.toBe(before);
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect.poll(() => first.getAttribute("d")).toBe(before);
    await context.close();
  });

  test("the arrow keys, [ and ], D and X work on the focused card, and never while typing", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, DESKTOP);
    const s = await seed(page);
    const extra = (await api<MutationResponse<TaskView>>(page, "POST", "/api/tasks", { title: unique("Buy ribbon"), project_id: s.project.id })).row;
    await openLanes(page, `?project=${s.project.id}`);
    const focusedId = () => page.evaluate(() => document.activeElement?.closest("[data-task-id]")?.getAttribute("data-task-id") ?? null);

    // Up and down inside a lane, left and right to the next lane.
    await card(page, s.bystander).focus();
    const ready = await lane(page, "ready").locator(".lane-card").evaluateAll((els) => els.map((el) => el.getAttribute("data-task-id")));
    expect(ready).toEqual([s.bystander.id, extra.id]);
    await page.keyboard.press("ArrowDown");
    expect(await focusedId()).toBe(extra.id);
    await page.keyboard.press("ArrowDown");
    expect(await focusedId()).toBe(extra.id);
    await page.keyboard.press("ArrowUp");
    expect(await focusedId()).toBe(s.bystander.id);
    await page.keyboard.press("ArrowRight");
    expect(await focusedId()).toBe(s.b.id);
    await page.keyboard.press("ArrowRight");
    expect(await focusedId()).toBe(s.a.id);
    await page.keyboard.press("ArrowRight");
    expect(await focusedId()).toBe(s.a.id);
    await page.keyboard.press("ArrowLeft");
    expect(await focusedId()).toBe(s.b.id);

    // [ and ] along the chain from the focused card; the chain follows.
    await page.keyboard.press("]");
    await expect(card(page, s.c)).toHaveAttribute("data-chain", "selected");
    await expect.poll(focusedId).toBe(s.c.id);
    await page.keyboard.press("]");
    await expect(card(page, s.d)).toHaveAttribute("data-chain", "selected");
    await page.keyboard.press("]");
    await expect(card(page, s.d)).toHaveAttribute("data-chain", "selected");
    await page.keyboard.press("[");
    await page.keyboard.press("[");
    await expect(card(page, s.b)).toHaveAttribute("data-chain", "selected");
    await page.keyboard.press("[");
    await expect(card(page, s.a)).toHaveAttribute("data-chain", "selected");

    // D starts the focused task and again takes it back; X ticks it off.
    await card(page, s.bystander).focus();
    await page.keyboard.press("d");
    await expect(lane(page, "doing").locator(`[data-task-id="${s.bystander.id}"]`)).toBeVisible();
    await expect.poll(focusedId).toBe(s.bystander.id);
    await page.keyboard.press("d");
    await expect(lane(page, "ready").locator(`[data-task-id="${s.bystander.id}"]`)).toBeVisible();
    await expect.poll(focusedId).toBe(s.bystander.id);
    await page.keyboard.press("x");
    await expect(lane(page, "done").locator(`[data-task-id="${s.bystander.id}"]`)).toBeVisible();

    // Typing in a field never triggers them: "/" opens Jump, and d, x and [ stay text.
    await page.keyboard.press("/");
    const search = page.getByRole("dialog", { name: "Jump" }).getByLabel("Find a task or note");
    await expect(search).toBeFocused();
    await search.pressSequentially("dx[");
    await expect(search).toHaveValue("dx[");
    await expect(lane(page, "ready").locator(`[data-task-id="${extra.id}"]`)).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Jump" })).toHaveCount(0);
    await context.close();
  });

  test("Jump opens with / and Ctrl+K, and the shortcuts dialog lists the Lanes keys", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, DESKTOP);
    const s = await seed(page);
    await openLanes(page, `?project=${s.project.id}`);
    await page.keyboard.press("Control+k");
    const dialog = page.getByRole("dialog", { name: "Jump" });
    await expect(dialog).toBeVisible();
    await dialog.getByLabel("Find a task or note").fill(`programmes ${s.tag}`);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(`item=task(:|%3A)${s.c.id}`));
    await expect(card(page, s.c)).toHaveAttribute("data-chain", "selected");
    await expect(page.locator(".chain-arrows .chain-arrow")).toHaveCount(3);

    // The chain bar moves along the chain too.
    await page.getByRole("group", { name: "Chain" }).getByRole("button", { name: "Next" }).click();
    await expect(card(page, s.d)).toHaveAttribute("data-chain", "selected");
    await expect(page.locator(".panel").getByLabel("Title")).toHaveValue(s.d.title);

    await page.getByRole("button", { name: "Keyboard shortcuts" }).click();
    const shortcuts = page.getByRole("dialog", { name: "Keyboard shortcuts" });
    await expect(shortcuts).toContainText("In Lanes, go to the previous or next step of the chain");
    await expect(shortcuts).toContainText("In Lanes, start the focused task, or take it back to Ready");
    await expect(shortcuts.locator("kbd", { hasText: "Ctrl+K" })).toBeVisible();
    await page.keyboard.press("Escape");
    await context.close();
  });

  test("Jump to a task a filter hides shows the whole board first", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, DESKTOP);
    const s = await seed(page);
    const other = await newProject(page, unique("Elsewhere"));
    await openLanes(page, `?project=${other.id}`);
    await expect(card(page, s.c)).toHaveCount(0);
    await page.keyboard.press("/");
    await page.getByRole("dialog", { name: "Jump" }).getByLabel("Find a task or note").fill(`chairs ${s.tag}`);
    await page.keyboard.press("Enter");
    await expect(card(page, s.d)).toHaveAttribute("data-chain", "selected");
    await expect(page).not.toHaveURL(/project=/);
    await context.close();
  });

  test("Ready now shows only what can be started, kept in the address, with its count", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, DESKTOP);
    const s = await seed(page);
    await openLanes(page, `?project=${s.project.id}`);
    const chip = page.getByRole("button", { name: /Ready now/ });
    await expect(chip).toHaveText(/Ready now\s*1/);
    await expect(chip).toHaveAttribute("aria-pressed", "false");
    await chip.click();
    await expect(page).toHaveURL(/ready=now/);
    await expect(chip).toHaveAttribute("aria-pressed", "true");
    await expect(card(page, s.bystander)).toBeVisible();
    for (const task of [s.a, s.b, s.c, s.d]) await expect(card(page, task)).toHaveCount(0);
    await expect(lane(page, "doing").locator(".lane-empty")).toHaveText("Hidden while Ready now is on.");
    await expect(page.locator(".app-header-note")).toHaveText("1 ready now");

    // With nothing ready the Ready lane says where to look and offers all lanes again.
    await actionsOf(page, s.bystander).click();
    await page.getByRole("menuitem", { name: "Start" }).click();
    await expect(lane(page, "ready").locator(".lane-empty")).toContainText("Nothing is ready. Open the Waiting lane to see what is holding things up.");
    await lane(page, "ready").getByRole("button", { name: "Show all lanes" }).click();
    await expect(page).not.toHaveURL(/ready=now/);
    await expect(card(page, s.c)).toBeVisible();
    await expect(chip).toHaveAttribute("aria-pressed", "false");

    // It survives a reload.
    await chip.click();
    await page.reload();
    await expect(page.getByRole("button", { name: /Ready now/ })).toHaveAttribute("aria-pressed", "true");
    await context.close();
  });
});

/** How far (px) the middle of a node is from the middle of the Map canvas. */
async function centreOffset(page: Page, node: Locator): Promise<number> {
  const [n, pane] = [await node.boundingBox(), await page.locator(".react-flow__pane").boundingBox()];
  if (!n || !pane) return Number.POSITIVE_INFINITY;
  return Math.hypot(n.x + n.width / 2 - (pane.x + pane.width / 2), n.y + n.height / 2 - (pane.y + pane.height / 2));
}

// Screenshots for the review: light and dark, phone and desktop, kept outside the repo
// (set SHOTS to a folder; without it these are skipped).
const SHOTS = process.env["SHOTS"];
for (const scheme of ["light", "dark"] as const) {
  for (const [name, options] of [["phone", PHONE], ["desktop", DESKTOP]] as const) {
    test(`screenshot: chains on ${name}, ${scheme}`, async ({ browser }) => {
      test.skip(SHOTS === undefined, "set SHOTS to a folder to take screenshots");
      const folder = SHOTS ?? "";
      mkdirSync(folder, { recursive: true });
      const { context, page } = await signedInPage(browser, 1, { ...options, colorScheme: scheme });
      const s = await seed(page);
      await openLanes(page, `?project=${s.project.id}`);
      if (name === "phone") {
        await tab(page, /^Waiting/).tap();
        await showChain(page, s.c, true);
        await expect(page.getByRole("dialog", { name: "Chain" })).toBeVisible();
        await page.waitForTimeout(500);
        await page.screenshot({ path: `${folder}/chain-sheet-${name}-${scheme}.png` });
        await page.getByRole("button", { name: "Close" }).tap();
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${folder}/chain-bar-${name}-${scheme}.png` });
        await page.getByRole("button", { name: "Jump to a task or note" }).tap();
        await page.getByLabel("Find a task or note").fill(`hall ${s.tag}`);
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${folder}/jump-${name}-${scheme}.png` });
      } else {
        await showChain(page, s.c, false);
        await expect(page.locator(".chain-arrows .chain-arrow")).toHaveCount(3);
        await page.waitForTimeout(500);
        await page.screenshot({ path: `${folder}/chain-${name}-${scheme}.png` });
        await page.keyboard.press("Escape");
        await page.keyboard.press("/");
        await page.getByLabel("Find a task or note").fill(`hall ${s.tag}`);
        await page.waitForTimeout(300);
        await page.screenshot({ path: `${folder}/jump-${name}-${scheme}.png` });
      }
      await context.close();
    });
  }
}
