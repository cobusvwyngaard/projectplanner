// Accessibility of the Lanes board on a phone (390 px, touch): names and roles,
// regions, focus going back to what opened a sheet, and touch targets of 44 px.
// The Map's one-line purpose and the address forms that must keep working are
// checked here too. Each test works in its own made-up project.

import { expect, test, type Locator, type Page } from "@playwright/test";
import type { MutationResponse } from "../src/shared/api";
import type { Project, TaskView } from "../src/shared/types";
import { api, signedInPage, unique } from "./helpers";

const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 } as const;

interface Seed {
  project: Project;
  prerequisite: TaskView;
  waiter: TaskView;
  bystander: TaskView;
}

/** A prerequisite (ready), a task that waits for it, and one more ready task. */
async function seed(page: Page): Promise<Seed> {
  const project = (await api<MutationResponse<Project>>(page, "POST", "/api/projects", { name: unique("Reunion"), colour_hex: "#0f766e" })).row;
  const make = async (title: string): Promise<TaskView> =>
    (await api<MutationResponse<TaskView>>(page, "POST", "/api/tasks", { title: unique(title), project_id: project.id })).row;
  const prerequisite = await make("Book the hall");
  const waiter = await make("Send invitations");
  const bystander = await make("Buy balloons");
  await api(page, "POST", "/api/links", { depends: { before: { type: "task", id: prerequisite.id }, after: { type: "task", id: waiter.id } } });
  return { project, prerequisite, waiter, bystander };
}

async function openLanes(page: Page, s: Seed): Promise<void> {
  await page.goto(`/board?project=${s.project.id}`);
  await expect(page.locator(".lanes")).toBeVisible();
}

const actionsOf = (page: Page, task: TaskView) => page.getByRole("button", { name: `Actions for “${task.title}”` });

async function expectTouchTarget(target: Locator, what: string): Promise<void> {
  const box = await target.boundingBox();
  expect(box, `${what} is on the screen`).not.toBeNull();
  expect(box?.height ?? 0, `${what} is at least 44 px high`).toBeGreaterThanOrEqual(43.5);
  expect(box?.width ?? 0, `${what} is at least 44 px wide`).toBeGreaterThanOrEqual(43.5);
}

test.describe("Lanes accessibility on a phone", () => {
  test("lane tabs are a tablist wired to their lanes, and the lane is a labelled region", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    await openLanes(page, s);

    await expect(page.getByRole("tablist", { name: "Lanes" })).toBeVisible();
    for (const stage of ["waiting", "ready", "doing", "done"]) {
      const tab = page.locator(`[data-lane-tab="${stage}"]`);
      await expect(tab).toHaveAttribute("role", "tab");
      await expect(tab).toHaveAttribute("aria-controls", `lane-${stage}`);
      await expect(page.locator(`#lane-${stage}`)).toHaveCount(1);
    }
    await expect(page.getByRole("tab", { selected: true })).toHaveText(/Ready/);

    // Ready holds the prerequisite and the bystander; the lane is named with its count.
    await expect(page.getByRole("region", { name: "Ready, 2 tasks" })).toBeVisible();
    await expect(page.getByRole("list", { name: new RegExp(`^${s.project.name}, 2 tasks$`) })).toBeVisible();
    await expect(page.getByRole("listitem", { name: `${s.prerequisite.title}, Ready` })).toBeVisible();

    await page.getByRole("tab", { name: /Waiting/ }).click();
    await expect(page.getByRole("region", { name: "Waiting, 1 task" })).toBeVisible();
    await expect(page.getByRole("tab", { selected: true })).toHaveText(/Waiting/);
    await context.close();
  });

  test("every button, link, field and select on the board has a name", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    await openLanes(page, s);
    const nameless = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea")]
        .filter((el) => el.getClientRects().length > 0 && !el.closest("[inert]"))
        .filter((el) => {
          const named = el.getAttribute("aria-label") ?? el.getAttribute("aria-labelledby") ?? "";
          const labels = el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement ? [...(el.labels ?? [])].map((l) => l.textContent ?? "").join("") : "";
          return named.trim() === "" && labels.trim() === "" && (el.textContent ?? "").trim() === "" && (el.getAttribute("title") ?? "") === "";
        })
        .map((el) => el.outerHTML.slice(0, 120)),
    );
    expect(nameless).toEqual([]);
    await context.close();
  });

  test("the controls a thumb uses are at least 44 px", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    await openLanes(page, s);

    for (const name of ["Lanes", "Sequence", "Map"]) await expectTouchTarget(page.getByRole("group", { name: "Board view" }).getByRole("button", { name, exact: true }), `the ${name} view button`);
    for (const stage of ["waiting", "ready", "doing", "done"]) await expectTouchTarget(page.locator(`[data-lane-tab="${stage}"]`), `the ${stage} tab`);
    await expectTouchTarget(page.getByRole("button", { name: "Jump to a task or note" }), "Jump");
    await expectTouchTarget(page.getByRole("button", { name: /^Filter/ }), "Filter");
    await expectTouchTarget(page.getByRole("button", { name: "Notes" }), "Notes");
    await expectTouchTarget(actionsOf(page, s.prerequisite), "the card menu button");
    await expectTouchTarget(page.locator(`.lane-card[data-task-id="${s.prerequisite.id}"] .lane-check`), "the tick box");
    await expectTouchTarget(page.locator("#lane-ready .row-heading-button").first(), "the row heading");
    await context.close();
  });

  test("Jump, Filter, Notes and the card menu close with Escape and give focus back", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    await openLanes(page, s);

    for (const [button, dialog] of [
      [page.getByRole("button", { name: "Jump to a task or note" }), page.getByRole("dialog", { name: "Jump" })],
      [page.getByRole("button", { name: /^Filter/ }), page.getByRole("dialog", { name: "Filter the board" })],
      [page.getByRole("button", { name: "Notes" }), page.getByRole("dialog", { name: "Notes" })],
    ] as const) {
      await button.click();
      await expect(dialog).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(button).toBeFocused();
    }

    const menuButton = actionsOf(page, s.prerequisite);
    await menuButton.click();
    await expect(page.getByRole("menu", { name: `Actions for “${s.prerequisite.title}”` })).toBeVisible();
    await expect(page.getByRole("menuitem").first()).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await expect(menuButton).toBeFocused();
    await context.close();
  });

  test("Tab stays inside an open sheet", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    await openLanes(page, s);
    await page.getByRole("button", { name: "Jump to a task or note" }).click();
    const dialog = page.getByRole("dialog", { name: "Jump" });
    await expect(dialog).toBeVisible();
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press("Tab");
      expect(await dialog.evaluate((el) => el.contains(document.activeElement))).toBe(true);
    }
    await context.close();
  });

  test("the Chain sheet closes with Escape and gives focus back to the card menu button", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    await openLanes(page, s);
    const menuButton = actionsOf(page, s.prerequisite);
    await menuButton.click();
    await page.getByRole("menuitem", { name: "Show chain" }).click();
    const sheet = page.getByRole("dialog", { name: "Chain" });
    await expect(sheet).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(sheet).toHaveCount(0);
    await expect(menuButton).toBeFocused();
    await context.close();
  });

  test("a drag is described aloud only for the keyboard, and politely", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    await openLanes(page, s);
    await expect(page.locator('[role="status"][aria-live="polite"]').first()).toHaveCount(1);
    await page.locator(`.lane-card[data-task-id="${s.prerequisite.id}"]`).focus();
    await page.keyboard.press("Space");
    await expect(page.getByRole("status").filter({ hasText: "Picked up" })).toBeVisible();
    await page.keyboard.press("Escape");
    await context.close();
  });
});

test.describe("The Board's address forms", () => {
  test("the Map says what it is for, and /board opens Lanes", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    await page.goto("/board?view=map");
    await expect(page.getByText("Free layout of everything")).toBeVisible();
    await page.goto("/board");
    await expect(page.locator(".lanes")).toBeVisible();
    await expect(page.getByRole("group", { name: "Board view" }).getByRole("button", { name: "Lanes" })).toHaveAttribute("aria-pressed", "true");
    await context.close();
  });

  test("a stored link to /board?item=task:<id> opens the panel on the Lanes view", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    await page.goto(`/board?item=task:${s.prerequisite.id}`);
    await expect(page.locator(".lanes")).toBeVisible();
    await expect(page.locator(".panel").getByRole("heading", { name: "Task" })).toBeVisible();
    await expect(page.locator(".panel").getByRole("textbox", { name: "Title" })).toHaveValue(s.prerequisite.title);
    await context.close();
  });
});
