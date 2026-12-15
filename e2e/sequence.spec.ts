// The Sequence view, phone first: a 390 px screen with touch, then a wide
// screen. Each test works in its own made-up project (the project filter in
// the address isolates its tasks from the rest of the shared test database).

import { expect, test, type Page } from "@playwright/test";
import type { MutationResponse } from "../src/shared/api";
import type { Project, TaskView } from "../src/shared/types";
import { api, signedInPage, unique } from "./helpers";

const SHOTS = process.env["SEQUENCE_SHOTS"];
const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 3 } as const;
const DESKTOP = { viewport: { width: 1440, height: 900 } } as const;

async function newProject(page: Page, name: string): Promise<Project> {
  return (await api<MutationResponse<Project>>(page, "POST", "/api/projects", { name, colour_hex: "#0f766e" })).row;
}

async function newTask(page: Page, project: Project, title: string): Promise<TaskView> {
  return (await api<MutationResponse<TaskView>>(page, "POST", "/api/tasks", { title: unique(title), project_id: project.id })).row;
}

async function link(page: Page, before: TaskView, after: TaskView): Promise<void> {
  await api(page, "POST", "/api/links", { depends: { before: { type: "task", id: before.id }, after: { type: "task", id: after.id } } });
}

/** A project with a three-task chain, a separate pair, and one task on its own. */
async function seed(page: Page) {
  const project = await newProject(page, unique("Wedding"));
  const [a, b, c, d, e, alone] = [
    await newTask(page, project, "Book venue"),
    await newTask(page, project, "Send invitations"),
    await newTask(page, project, "Collect replies"),
    await newTask(page, project, "Buy rings"),
    await newTask(page, project, "Engrave rings"),
    await newTask(page, project, "Write vows"),
  ];
  await link(page, a, b);
  await link(page, b, c);
  await link(page, d, e);
  return { project, a, b, c, d, e, alone };
}

async function openSequence(page: Page, query: string): Promise<void> {
  await page.goto(`/board?view=sequence&${query}`);
  await expect(page.locator(".seq-view")).toBeVisible();
}

const card = (page: Page, task: TaskView) => page.locator(`.seq-card[data-task-id="${task.id}"]`);

test.describe("on a phone", () => {
  test("lists a chain as Step 1, Step 2, Step 3 in order, and an unlinked task as Independent", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    await openSequence(page, `project=${s.project.id}`);
    await expect(page.locator(".seq-step-heading")).toHaveText(["Step 1", "Step 2", "Step 3"]);
    await expect(page.locator('.seq-step[data-step="1"]').locator(`[data-task-id="${s.a.id}"]`)).toBeVisible();
    await expect(page.locator('.seq-step[data-step="2"]').locator(`[data-task-id="${s.b.id}"]`)).toBeVisible();
    await expect(page.locator('.seq-step[data-step="3"]').locator(`[data-task-id="${s.c.id}"]`)).toBeVisible();
    await expect(page.locator("[data-independent]").locator(`[data-task-id="${s.alone.id}"]`)).toBeVisible();
    await expect(page.locator(".seq-step").locator(`[data-task-id="${s.alone.id}"]`)).toHaveCount(0);
    // The stage is a word as well as an icon, and a waiting task says what it waits for.
    await expect(card(page, s.b)).toContainText("Waiting");
    await expect(card(page, s.b).locator(".task-waiting")).toHaveText(`Waiting for "${s.a.title}"`);
    await expect(card(page, s.a)).toContainText("Ready");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/phone-light.png` });
    await context.close();
  });

  test("selecting a task lights up its chain and dims the rest", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    await openSequence(page, `project=${s.project.id}`);
    await card(page, s.b).getByRole("button", { name: /Show the chain of/ }).tap();
    await expect(card(page, s.b)).toHaveAttribute("data-focus", "selected");
    await expect(card(page, s.a)).toHaveAttribute("data-focus", "chain");
    await expect(card(page, s.c)).toHaveAttribute("data-focus", "chain");
    await expect(card(page, s.d)).toHaveAttribute("data-focus", "dim");
    await expect(card(page, s.a).locator(".seq-number")).toHaveText("1");
    await expect(card(page, s.b).locator(".seq-number")).toHaveText("2");
    await expect(card(page, s.c).locator(".seq-number")).toHaveText("3");
    await expect(page).not.toHaveURL(/item=/);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/phone-chain-light.png` });
    // Pressing the same button again clears it.
    await card(page, s.b).getByRole("button", { name: /Clear the chain of/ }).tap();
    await expect(card(page, s.d)).toHaveAttribute("data-focus", "plain");
    await context.close();
  });

  test("tapping a card opens the item panel", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    await openSequence(page, `project=${s.project.id}`);
    await card(page, s.c).locator(".seq-card-main").tap();
    await expect(page).toHaveURL(new RegExp(`item=task(:|%3A)${s.c.id}`));
    await expect(page.locator(".panel")).toBeVisible();
    await context.close();
  });

  test("a chain of four or more folds into one row that opens and folds again", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const project = await newProject(page, unique("Build"));
    const tasks: TaskView[] = [];
    for (const title of ["Dig", "Pour", "Lay", "Roof", "Paint"]) tasks.push(await newTask(page, project, title));
    for (let i = 1; i < tasks.length; i++) {
      const before = tasks[i - 1];
      const after = tasks[i];
      if (before && after) await link(page, before, after);
    }
    await openSequence(page, `project=${project.id}`);
    const folded = page.locator(".seq-card--folded");
    await expect(folded).toContainText("Chain of 5");
    await expect(page.locator(".seq-card[data-task-id]")).toHaveCount(0);
    await folded.getByRole("button").tap();
    await expect(page.locator(".seq-card[data-task-id]")).toHaveCount(5);
    await expect(page.locator(".seq-step-heading")).toHaveCount(5);
    await page.getByRole("button", { name: /Fold the chain from/ }).tap();
    await expect(page.locator(".seq-card--folded")).toContainText("Chain of 5");
    await context.close();
  });

  test("the Independent group starts folded when it holds more than five tasks", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const project = await newProject(page, unique("Errands"));
    for (let i = 0; i < 6; i++) await newTask(page, project, `Errand ${i}`);
    const [x, y] = [await newTask(page, project, "First"), await newTask(page, project, "Second")];
    await link(page, x, y);
    await openSequence(page, `project=${project.id}`);
    const group = page.locator("[data-independent]");
    await expect(group.getByRole("button", { name: /Independent/ })).toHaveAttribute("aria-expanded", "false");
    await expect(group.locator(".seq-card")).toHaveCount(0);
    await group.getByRole("button", { name: /Independent/ }).tap();
    await expect(group.locator(".seq-card")).toHaveCount(6);
    await context.close();
  });

  test("a project heading folds its steps away", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    await openSequence(page, `project=${s.project.id}`);
    const heading = page.locator(".seq-project .row-heading-button").first();
    await heading.tap();
    await expect(page.locator(".seq-step")).toHaveCount(0);
    await heading.tap();
    await expect(page.locator(".seq-step")).toHaveCount(3);
    await context.close();
  });

  test("the filters live in the address and keep when the view changes", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    const s = await seed(page);
    const other = await newProject(page, unique("Garden"));
    const [p, q] = [await newTask(page, other, "Plant"), await newTask(page, other, "Water")];
    await link(page, p, q);
    await openSequence(page, "");
    await page.getByRole("button", { name: "Filter" }).tap();
    await page.getByRole("dialog").getByLabel("Project").selectOption(s.project.id);
    await expect(page).toHaveURL(new RegExp(`project=${s.project.id}`));
    await page.getByRole("dialog").getByRole("button", { name: "Show the sequence" }).tap();
    await expect(page.locator(".seq-project")).toHaveCount(1);
    await expect(page.locator(".seq-project")).toContainText(s.project.name);
    await page.getByRole("group", { name: "Board view" }).getByRole("button", { name: "Lanes" }).tap();
    await expect(page).toHaveURL(new RegExp(`project=${s.project.id}`));
    await context.close();
  });

  test("dark mode keeps the chain focus visible", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, { ...PHONE, colorScheme: "dark" });
    const s = await seed(page);
    await openSequence(page, `project=${s.project.id}`);
    await card(page, s.b).getByRole("button", { name: /Show the chain of/ }).tap();
    await expect(card(page, s.a)).toHaveAttribute("data-focus", "chain");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/phone-chain-dark.png` });
    await context.close();
  });

  test("says so kindly when nothing is linked yet", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, PHONE);
    await page.route("**/api/bootstrap", async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as { links: unknown[] };
      await route.fulfill({ response, json: { ...body, links: [] } });
    });
    await page.goto("/board?view=sequence");
    await expect(page.getByRole("heading", { name: "No dependencies yet" })).toBeVisible();
    await expect(page.getByText("Link tasks to see the order they follow.")).toBeVisible();
    await page.getByRole("link", { name: "Open the Map" }).tap();
    await expect(page).toHaveURL(/view=map/);
    await context.close();
  });
});

test.describe("on a wide screen", () => {
  test("draws steps as columns with arrows between them, and emphasises the selected chain", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, DESKTOP);
    const s = await seed(page);
    await openSequence(page, `project=${s.project.id}`);
    await expect(page.locator(".seq-colhead")).toHaveText(["Step 1", "Step 2", "Step 3"]);
    const x = async (t: TaskView) => (await card(page, t).boundingBox())?.x ?? 0;
    expect(await x(s.b)).toBeGreaterThan(await x(s.a));
    expect(await x(s.c)).toBeGreaterThan(await x(s.b));
    await expect(page.locator(".seq-arrow")).toHaveCount(3);
    await expect(page.locator(".seq-arrow--chain, .seq-arrow--faint")).toHaveCount(0);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/desktop-light.png` });

    await card(page, s.b).locator(".seq-card-main").click();
    await expect(card(page, s.b)).toHaveAttribute("data-focus", "selected");
    await expect(page.locator(".seq-arrow--chain")).toHaveCount(2);
    await expect(page.locator(".seq-arrow--faint")).toHaveCount(1);
    await expect(card(page, s.d)).toHaveAttribute("data-focus", "dim");
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/desktop-chain-light.png` });
    await page.keyboard.press("Escape");
    await expect(page.locator(".seq-arrow--chain")).toHaveCount(0);
    await context.close();
  });

  test("cards can be reached and opened with the keyboard", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, DESKTOP);
    const s = await seed(page);
    await openSequence(page, `project=${s.project.id}`);
    await card(page, s.a).locator(".seq-card-main").focus();
    await expect(card(page, s.a).locator(".seq-card-main")).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(new RegExp(`item=task(:|%3A)${s.a.id}`));
    await context.close();
  });

  test("a long arrow skips a step above or below the cards", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, DESKTOP);
    const s = await seed(page);
    await link(page, s.a, s.c);
    await openSequence(page, `project=${s.project.id}`);
    await expect(page.locator(".seq-arrow--long")).toHaveCount(1);
    await expect(page.locator(".seq-arrow")).toHaveCount(4);
    await context.close();
  });

  test("All lists each project's diagram one after another, with a sticky step header", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, DESKTOP);
    const s = await seed(page);
    await openSequence(page, "");
    await expect(page.locator(`.seq-project[data-project="${s.project.id}"] .seq-colheads`)).toBeVisible();
    expect(await page.locator(".seq-project").count()).toBeGreaterThanOrEqual(1);
    await expect(page.locator(".seq-colheads").first()).toHaveCSS("position", "sticky");
    await context.close();
  });

  test("dark mode keeps the diagram readable", async ({ browser }) => {
    const { context, page } = await signedInPage(browser, 1, { ...DESKTOP, colorScheme: "dark" });
    const s = await seed(page);
    await openSequence(page, `project=${s.project.id}`);
    await card(page, s.b).locator(".seq-card-main").click();
    await expect(page.locator(".seq-arrow--chain")).toHaveCount(2);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/desktop-chain-dark.png` });
    await context.close();
  });
});
