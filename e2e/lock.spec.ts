// The app lock's code screen. The e2e server runs with no lock, so these tests
// mock GET /api/lock and POST /api/lock/unlock in the browser. The code is a
// made-up value that exists only in this file; the real one is a Worker secret.

import { expect, test, type Page } from "@playwright/test";
import { signIn, signedInPage } from "./helpers";

const CODE = "2468";

/** Switch the lock on in this page: the right code unlocks, any other is a 400. */
async function lockOn(page: Page, unlock?: Parameters<Page["route"]>[1]): Promise<void> {
  await page.route("**/api/lock", (route) => route.fulfill({ json: { enabled: true } }));
  await page.route(
    "**/api/lock/unlock",
    unlock ??
      (async (route) => {
        const body: unknown = route.request().postDataJSON();
        const code = typeof body === "object" && body !== null && "code" in body ? body.code : undefined;
        if (code === CODE) await route.fulfill({ json: { ok: true } });
        else await route.fulfill({ status: 400, json: { error: { code: "invalid_request", message: "That code is not right." } } });
      }),
  );
}

test("the lock screen shows instead of the board, and no planner data is fetched behind it", async ({ page }) => {
  await signIn(page, 1);
  await lockOn(page);
  const requests: string[] = [];
  page.on("request", (request) => requests.push(new URL(request.url()).pathname));
  await page.goto("/board");
  await expect(page.getByRole("heading", { name: "Shared Planner" })).toBeVisible();
  const field = page.getByLabel("Enter your code");
  await expect(field).toBeFocused();
  await expect(field).toHaveAttribute("inputmode", "numeric");
  await expect(field).toHaveAttribute("autocomplete", "off");
  await expect(field).toHaveAttribute("type", "password");
  await expect(page.getByRole("button", { name: "Unlock" })).toBeVisible();
  await expect(page.locator(".app-header")).toHaveCount(0);
  await expect(page.locator(".react-flow")).toHaveCount(0);
  expect(requests).not.toContain("/api/bootstrap");
});

test("a wrong code shows the error and the right code opens the board", async ({ page }) => {
  await signIn(page, 1);
  await lockOn(page);
  await page.goto("/board");
  const field = page.getByLabel("Enter your code");
  await field.fill("1357");
  await field.press("Enter");
  await expect(page.getByRole("alert")).toContainText("That code is not right");
  await expect(field).toHaveAttribute("aria-invalid", "true");
  await expect(page.locator(".app-header")).toHaveCount(0);

  await page.getByRole("button", { name: "Show code" }).click();
  await expect(field).toHaveAttribute("type", "text");
  await field.fill(CODE);
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.locator(".app-header")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Board" })).toBeVisible();
  await expect(page).toHaveURL(/\/board$/);
});

test("a reload asks for the code again, and nothing about the lock is stored in the browser", async ({ page }) => {
  await signIn(page, 1);
  await lockOn(page);
  await page.goto("/list");
  await page.getByLabel("Enter your code").fill(CODE);
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.locator(".app-header")).toBeVisible();

  const stored = await page.evaluate(() => ({ local: Object.keys(localStorage), session: Object.keys(sessionStorage) }));
  expect(stored.session).toEqual([]);
  expect(stored.local.filter((key) => /lock|code/i.test(key))).toEqual([]);
  expect((await page.context().cookies()).filter((cookie) => /lock|code/i.test(cookie.name))).toEqual([]);

  await page.reload();
  await expect(page.getByLabel("Enter your code")).toBeVisible();
  await expect(page.locator(".app-header")).toHaveCount(0);
});

test("the Lock button asks for the code again without a reload", async ({ page }) => {
  await signIn(page, 1);
  await lockOn(page);
  await page.goto("/list");
  await page.getByLabel("Enter your code").fill(CODE);
  await page.getByRole("button", { name: "Unlock" }).click();
  await expect(page.locator(".app-header")).toBeVisible();

  await page.evaluate(() => {
    document.body.dataset.stillHere = "yes";
  });
  await page.locator(".sidebar").getByRole("button", { name: "Lock" }).click();
  await expect(page.getByLabel("Enter your code")).toBeFocused();
  await expect(page.locator(".app-header")).toHaveCount(0);
  expect(await page.evaluate(() => document.body.dataset.stillHere)).toBe("yes");

  await page.getByLabel("Enter your code").fill(CODE);
  await page.keyboard.press("Enter");
  await expect(page.locator(".app-header")).toBeVisible();
  await expect(page).toHaveURL(/\/list$/);
});

test("on a phone the avatar menu has a Lock item", async ({ browser }) => {
  const { context, page } = await signedInPage(browser, 1, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  await lockOn(page);
  await page.goto("/list");
  await page.getByLabel("Enter your code").fill(CODE);
  await page.getByRole("button", { name: "Unlock" }).click();
  await page.locator(".app-header").getByRole("button", { name: /^Signed in as/ }).click();
  await page.getByRole("menuitem", { name: "Lock" }).click();
  await expect(page.getByLabel("Enter your code")).toBeVisible();
  await context.close();
});

test("too many wrong codes shows the wait from Retry-After", async ({ page }) => {
  await signIn(page, 1);
  await lockOn(page, (route) =>
    route.fulfill({
      status: 429,
      headers: { "Retry-After": "30" },
      json: { error: { code: "too_many_attempts", message: "Too many tries." } },
    }),
  );
  await page.goto("/board");
  await page.getByLabel("Enter your code").fill("1357");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alert")).toContainText("Too many tries. Wait a minute.");
  await expect(page.getByRole("status")).toContainText(/You can try again in (30|29) seconds/);
  await expect(page.getByRole("button", { name: "Unlock" })).toBeDisabled();
});

test("when the lock cannot be checked the app stays closed and Try again recovers", async ({ page }) => {
  await signIn(page, 1);
  let fail = true;
  await page.route("**/api/lock", (route) =>
    fail ? route.fulfill({ status: 500, json: { error: { code: "internal_error", message: "Something went wrong." } } }) : route.fulfill({ json: { enabled: false } }),
  );
  await page.goto("/board");
  await expect(page.getByRole("alert")).toContainText("could not check the lock");
  await expect(page.locator(".app-header")).toHaveCount(0);
  fail = false;
  await page.getByRole("button", { name: "Try again" }).click();
  await expect(page.locator(".app-header")).toBeVisible();
  await expect(page.getByRole("button", { name: "Lock" })).toHaveCount(0);
});
