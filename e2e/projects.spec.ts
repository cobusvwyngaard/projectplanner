// Projects (docs/testing-findings.md, item 7): a grouping of tasks, like a
// label with a due date. Create one on the Projects page, put tasks in it,
// change and clear a task's project, filter the Board and the List by project,
// and archive a project without losing its tasks. Every state is also drawn
// in the light and the dark scheme, with screenshots in test-results (which
// is not committed).

import { expect, test, type Page } from "@playwright/test";
import type { MutationResponse } from "../src/shared/api";
import type { Project, TaskView } from "../src/shared/types";
import { api, bootstrap, mapPath, signIn, unique } from "./helpers";

const SHOTS = "test-results/projects-shots";

const panel = (page: Page) => page.locator(".panel");
const card = (page: Page, task: TaskView) => page.locator(`.react-flow__node[data-id="task:${task.id}"]`);

async function newProject(page: Page, name: string, extra: Record<string, unknown> = {}): Promise<Project> {
  return (await api<MutationResponse<Project>>(page, "POST", "/api/projects", { name, colour_hex: "#0f766e", ...extra })).row;
}

async function newTask(page: Page, title: string, extra: Record<string, unknown> = {}): Promise<TaskView> {
  return (await api<MutationResponse<TaskView>>(page, "POST", "/api/tasks", { title, ...extra })).row;
}

async function projectOf(page: Page, task: TaskView): Promise<string | null | undefined> {
  return (await bootstrap(page)).tasks.find((t) => t.id === task.id)?.project_id;
}

/** Draw the page in both colour schemes: assert what is shown, and keep a screenshot of each. */
async function inBothSchemes(page: Page, name: string, check: () => Promise<void>): Promise<void> {
  for (const scheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await check();
    await page.screenshot({ path: `${SHOTS}/${name}-${scheme}.png` });
  }
  await page.emulateMedia({ colorScheme: "light" });
}

test.beforeEach(async ({ page }) => {
  await signIn(page, 1);
});

test("create a project, make a task in it, then change and clear the task's project", async ({ page }) => {
  const name = unique("Kitchen");
  const other = await newProject(page, unique("Garden"), { colour_hex: "#b45309" });

  await page.goto("/projects");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Create project" }).click();
  const projectCard = page.locator(".project-card").filter({ hasText: name });
  await expect(projectCard).toBeVisible();
  await expect(projectCard).toContainText("0 open");
  const project = (await bootstrap(page)).projects.find((p) => p.name === name);
  if (!project) throw new Error("The project was not saved.");

  // Rename, date and archive controls are on the card.
  await projectCard.getByRole("button", { name: `Edit ${name}` }).click();
  await projectCard.getByLabel("Description").fill("New tiles and taps");
  await projectCard.getByLabel("Description").blur();
  await projectCard.getByLabel("Due date").fill("2027-02-01");
  await projectCard.getByLabel("Due date").blur();
  await expect
    .poll(async () => (await bootstrap(page)).projects.find((p) => p.id === project.id))
    .toMatchObject({ description: "New tiles and taps", due_date: "2027-02-01" });
  await projectCard.getByRole("button", { name: "Done editing" }).click();

  // A task made in the List, in that project.
  const title = unique("Order tiles");
  await page.goto("/list");
  await page.getByLabel("Add a task for yourself").fill(title);
  await page.getByLabel("Project for the new task").selectOption({ label: name });
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const row = page.getByRole("tabpanel").locator(".row").filter({ hasText: title });
  await expect(row).toBeVisible();
  await expect(row.locator(".project-chip")).toContainText(name);
  const task = (await bootstrap(page)).tasks.find((t) => t.title === title);
  if (!task) throw new Error("The task was not saved.");
  expect(task.project_id).toBe(project.id);
  await inBothSchemes(page, "list-chip", async () => {
    await expect(row.locator(".project-chip")).toBeVisible();
  });

  // The Projects page counts it and lists it under the project.
  await page.goto("/projects");
  await expect(projectCard).toContainText("1 open");
  await projectCard.getByRole("button", { name: title }).click();
  await expect(panel(page).getByRole("heading", { name: "Task" })).toBeVisible();
  await expect(panel(page).getByLabel("Project", { exact: true })).toHaveValue(project.id);
  await inBothSchemes(page, "panel-project", async () => {
    await expect(panel(page).getByLabel("Project", { exact: true })).toBeVisible();
  });

  // Change it to another project, then clear it.
  await panel(page).getByLabel("Project", { exact: true }).selectOption({ label: other.name });
  await expect.poll(() => projectOf(page, task)).toBe(other.id);
  await panel(page).getByLabel("Project", { exact: true }).selectOption({ label: "No project" });
  await expect.poll(() => projectOf(page, task)).toBeNull();
  await expect(panel(page).getByLabel("Project", { exact: true })).toHaveValue("");
  await expect(panel(page).locator(".timeline")).toContainText("Project");
  await expect(panel(page).locator(".timeline")).toContainText("No project");

  await page.goto("/projects");
  await inBothSchemes(page, "projects-page", async () => {
    await expect(page.locator(".project-card").filter({ hasText: name })).toBeVisible();
    await expect(page.locator(".project-card").filter({ hasText: name })).toContainText("0 open");
  });
});

test("the Board and the List can be filtered by project, and the filter stays in the address", async ({ page }) => {
  const mine = await newProject(page, unique("Wedding"));
  const spare = await newProject(page, unique("Holiday"), { colour_hex: "#b45309" });
  const inProject = await newTask(page, unique("Book the venue"), { project_id: mine.id, x: 80, y: 140, assignee_id: "00000000000000000000000001" });
  const elsewhere = await newTask(page, unique("Buy sun cream"), { project_id: spare.id, x: 520, y: 140, assignee_id: "00000000000000000000000001" });
  const loose = await newTask(page, unique("Water the plants"), { x: 960, y: 140, assignee_id: "00000000000000000000000001" });

  // The Board.
  await page.goto(mapPath());
  for (const task of [inProject, elsewhere, loose]) await expect(card(page, task)).toBeVisible();
  await expect(card(page, inProject).locator(".project-chip")).toContainText(mine.name);
  const filter = page.getByLabel("Project", { exact: true });
  await filter.selectOption({ label: mine.name });
  await expect(page).toHaveURL(new RegExp(`project=${mine.id}`));
  await expect(card(page, inProject)).toBeVisible();
  await expect(card(page, elsewhere)).toHaveCount(0);
  await expect(card(page, loose)).toHaveCount(0);
  await inBothSchemes(page, "board-filter-project", async () => {
    await expect(card(page, inProject).locator(".project-chip")).toBeVisible();
  });

  await page.reload();
  await expect(page.getByLabel("Project", { exact: true })).toHaveValue(mine.id);
  await expect(card(page, elsewhere)).toHaveCount(0);

  await page.getByLabel("Project", { exact: true }).selectOption({ label: "No project" });
  await expect(page).toHaveURL(/project=none/);
  await expect(card(page, loose)).toBeVisible();
  await expect(card(page, inProject)).toHaveCount(0);
  await expect(card(page, elsewhere)).toHaveCount(0);

  await page.getByLabel("Project", { exact: true }).selectOption({ label: "All projects" });
  await expect(page).not.toHaveURL(/project=/);
  for (const task of [inProject, elsewhere, loose]) await expect(card(page, task)).toBeVisible();

  // The List: the filter follows the address from the Board.
  await page.getByLabel("Project", { exact: true }).selectOption({ label: spare.name });
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "List" }).click();
  await expect(page).toHaveURL(new RegExp(`/list\\?project=${spare.id}`));
  const rows = page.getByRole("tabpanel").locator(".row");
  await page.getByRole("tab", { name: /^Mine/ }).click();
  await expect(rows.filter({ hasText: elsewhere.title })).toBeVisible();
  await expect(rows.filter({ hasText: inProject.title })).toHaveCount(0);
  await expect(rows.filter({ hasText: loose.title })).toHaveCount(0);

  await page.getByLabel("Project", { exact: true }).selectOption({ label: "No project" });
  await expect(rows.filter({ hasText: loose.title })).toBeVisible();
  await expect(rows.filter({ hasText: elsewhere.title })).toHaveCount(0);

  // Grouped by project: a heading for each project, and one for tasks in none.
  await page.getByLabel("Project", { exact: true }).selectOption({ label: "All projects" });
  await page.getByLabel("Group by project").check();
  const group = (name: string) => page.locator(".list-group").filter({ has: page.getByRole("heading", { name }) });
  await expect(group(mine.name)).toContainText(inProject.title);
  await expect(group(spare.name)).toContainText(elsewhere.title);
  await expect(group(mine.name)).not.toContainText(elsewhere.title);
  await expect(page.locator(".list-group").filter({ hasText: "No project" })).toContainText(loose.title);
  await inBothSchemes(page, "list-grouped", async () => {
    await expect(group(mine.name)).toBeVisible();
  });
  await page.getByLabel("Group by project").uncheck();
});

test("archiving a project keeps its tasks, which show it as archived", async ({ page }) => {
  const project = await newProject(page, unique("Old plans"));
  const task = await newTask(page, unique("Pick the paint"), { project_id: project.id, assignee_id: "00000000000000000000000001" });
  const spare = await newTask(page, unique("Sand the shelves"), { assignee_id: "00000000000000000000000001" });

  await page.goto("/projects");
  const active = page.locator(".project-list[aria-label='Projects'] .project-card").filter({ hasText: project.name });
  await expect(active).toContainText("1 open");
  await active.getByRole("button", { name: `Archive ${project.name}` }).click();
  const archived = page.locator(".archived-projects .project-card").filter({ hasText: project.name });
  await expect(archived).toBeVisible();
  await expect(archived).toContainText("1 open");
  await expect(active).toHaveCount(0);
  await inBothSchemes(page, "projects-archived", async () => {
    await expect(archived).toBeVisible();
  });

  // The task keeps the project and says it is archived.
  expect(await projectOf(page, task)).toBe(project.id);
  await page.goto("/list");
  const row = page.getByRole("tabpanel").locator(".row").filter({ hasText: task.title });
  await expect(row.locator(".project-chip")).toContainText(project.name);
  await expect(row.locator(".project-chip")).toHaveAttribute("title", /archived/);
  await row.getByRole("button", { name: task.title }).click();
  const select = panel(page).getByLabel("Project", { exact: true });
  await expect(select).toHaveValue(project.id);
  await expect(select.locator("option", { hasText: `${project.name} (archived)` })).toHaveCount(1);
  await inBothSchemes(page, "panel-archived-project", async () => {
    await expect(select).toBeVisible();
  });

  // Another task cannot be given the archived project.
  await page.keyboard.press("Escape");
  await row.getByRole("button", { name: task.title }).waitFor();
  await page.locator(".row").filter({ hasText: spare.title }).getByRole("button", { name: spare.title }).click();
  await expect(panel(page).getByLabel("Project", { exact: true }).locator("option", { hasText: project.name })).toHaveCount(0);

  // Bring it back: it can be chosen again.
  await page.goto("/projects");
  await archived.getByRole("button", { name: `Unarchive ${project.name}` }).click();
  await expect(active).toBeVisible();
  expect(await projectOf(page, task)).toBe(project.id);
});
