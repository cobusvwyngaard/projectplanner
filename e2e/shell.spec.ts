// The app shell: the sidebar on a wide screen, the avatar menu on a phone and
// the C shortcut for the capture sheet.

import { expect, test } from "@playwright/test";
import type { MutationResponse } from "../src/shared/api";
import type { TaskView } from "../src/shared/types";
import { api, bootstrap, mapPath, names, signIn, signedInPage, unique } from "./helpers";

test("the sidebar names the members and the signed-in person, and C opens the capture sheet", async ({ page }) => {
  await signIn(page, 1);
  await page.goto(mapPath());
  const { p1, p2 } = await names(page);
  const me = (await bootstrap(page)).me;
  const sidebar = page.locator(".sidebar");
  await expect(sidebar.locator(".brand-members")).toContainText(p1);
  await expect(sidebar.locator(".brand-members")).toContainText(p2);
  await expect(sidebar.locator(".sidebar-me-name")).toHaveText(me.display_name);
  await expect(sidebar.getByRole("navigation", { name: "Main" }).getByRole("link")).toHaveText([/^Board$/, /^List$/, /^Inbox/, /^Projects$/, /^Activity$/, /^Settings$/]);
  await expect(page.getByRole("heading", { level: 1, name: "Board" })).toBeVisible();

  await page.locator(".react-flow__pane").click({ position: { x: 5, y: 5 } });
  await page.keyboard.press("c");
  await expect(page.getByRole("button", { name: "Stop and save" })).toBeVisible({ timeout: 10_000 });
  await page.getByRole("button", { name: "Cancel" }).click();
});

test("on a phone the avatar menu holds Projects, Settings and Feedback", async ({ browser }) => {
  const { context, page } = await signedInPage(browser, 1, {
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 3,
  });
  await page.goto("/list");
  const avatar = page.locator(".app-header").getByRole("button", { name: /^Signed in as/ });
  await avatar.click();
  const menu = page.getByRole("menu", { name: "Account" });
  await expect(menu.getByRole("menuitem")).toHaveText(["Projects", "Settings", "Feedback"]);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);

  await avatar.click();
  await menu.getByRole("menuitem", { name: "Settings" }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(menu).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "Settings" })).toBeVisible();
  await context.close();
});

test("C does not open the capture sheet while the item panel is open", async ({ page }) => {
  await signIn(page, 1);
  const task = (await api<MutationResponse<TaskView>>(page, "POST", "/api/tasks", { title: unique("Panel open"), x: 60, y: 60 })).row;
  await page.goto(`/board?item=task:${task.id}`);
  const panel = page.locator(".panel");
  await expect(panel.getByRole("heading", { name: "Task" })).toBeFocused();
  await page.keyboard.press("c");
  await expect(page.getByRole("dialog", { name: "Capture" })).toHaveCount(0);
  await expect(panel).toBeVisible();
});