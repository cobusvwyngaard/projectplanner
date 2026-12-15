// The What's new window: when it opens, what it shows, and that what each
// person has seen is remembered on the server. The file name sorts first on
// purpose: the marker never moves backwards, and the other files close the
// window with "Got it", so this file needs both people untouched. It uses only
// the two people that exist, in order: the first test leaves person 2 unseen.

import { expect, test, type Browser, type Page } from "@playwright/test";
import type { WhatsNewSeenResponse } from "../src/shared/api";
import { WHATS_NEW } from "../src/shared/whats-new";
import { api, signInKeepingWhatsNew } from "./helpers";

test.describe.configure({ mode: "serial" });

const newest = WHATS_NEW[0];
const older = WHATS_NEW[1];
if (!newest || !older) throw new Error("These tests need at least two What's new entries.");

function windowOf(page: Page) {
  return page.getByRole("dialog", { name: "What's new" });
}

function seenOf(page: Page): Promise<WhatsNewSeenResponse> {
  return api<WhatsNewSeenResponse>(page, "GET", "/api/whats-new");
}

/** Sign in and wait until the app has asked the server what has been seen. */
async function signInAndAsk(page: Page, person: 1 | 2): Promise<void> {
  const asked = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/whats-new" && r.request().method() === "GET");
  await signInKeepingWhatsNew(page, person);
  await asked;
}

async function freshPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext();
  return context.newPage();
}

test("a first sign-in shows only the latest entry; Got it keeps it closed, here and in another browser", async ({ browser }) => {
  const first = await freshPage(browser);
  await signInAndAsk(first, 1);
  await expect(windowOf(first)).toBeVisible();
  await expect(windowOf(first).getByRole("heading", { name: newest.title })).toBeVisible();
  await expect(windowOf(first).getByRole("heading", { name: older.title })).toHaveCount(0);
  for (const point of newest.points) await expect(windowOf(first).getByText(point)).toBeVisible();
  await expect(windowOf(first).getByRole("button", { name: "Got it" })).toBeFocused();

  await windowOf(first).getByRole("button", { name: "Got it" }).click();
  await expect(windowOf(first)).toBeHidden();
  await expect.poll(async () => (await seenOf(first)).seen_id).toBe(newest.id);

  const reloaded = first.waitForResponse((r) => new URL(r.url()).pathname === "/api/whats-new");
  await first.reload();
  await reloaded;
  await expect(first.locator(".app-header")).toBeVisible();
  await expect(windowOf(first)).toBeHidden();

  // The same person in another browser: remembered on the server, not in this browser.
  const second = await freshPage(browser);
  await signInAndAsk(second, 1);
  await expect(windowOf(second)).toBeHidden();

  // A different person has not seen it.
  const other = await freshPage(browser);
  await signInAndAsk(other, 2);
  await expect(windowOf(other)).toBeVisible();

  await first.context().close();
  await second.context().close();
  await other.context().close();
});

test("with an older marker (set through the API) it shows the newer entries", async ({ browser }) => {
  const page = await freshPage(browser);
  await signInAndAsk(page, 2);
  const put = await api<WhatsNewSeenResponse>(page, "PUT", "/api/whats-new", { seen_id: older.id });
  expect(put.seen_id).toBe(older.id);

  const reloaded = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/whats-new");
  await page.reload();
  await reloaded;
  await expect(windowOf(page).getByRole("heading", { name: newest.title })).toBeVisible();
  await expect(windowOf(page).getByRole("heading", { name: older.title })).toHaveCount(0);
  await page.context().close();
});

test("it waits while the feedback sheet is open, then Escape closes it and remembers", async ({ browser }) => {
  const page = await freshPage(browser);
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/whats-new", async (route) => {
    if (route.request().method() === "GET") await held;
    await route.continue();
  });
  await signInKeepingWhatsNew(page, 2);
  await page.locator(".sidebar").getByRole("button", { name: "Send feedback" }).click();
  const sheet = page.getByRole("dialog", { name: "Feedback" });
  await expect(sheet).toBeVisible();

  const answered = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/whats-new" && r.request().method() === "GET");
  release();
  await answered;
  await expect(windowOf(page)).toBeHidden();
  await expect(sheet).toBeVisible();

  await sheet.getByRole("button", { name: "Close" }).click();
  await expect(windowOf(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(windowOf(page)).toBeHidden();
  await expect.poll(async () => (await seenOf(page)).seen_id).toBe(newest.id);
  await page.context().close();
});

test("Settings shows the whole history, newest first, without changing what is remembered", async ({ browser }) => {
  const page = await freshPage(browser);
  await signInAndAsk(page, 2);
  await expect(windowOf(page)).toBeHidden();
  await page.goto("/settings");
  await page.getByRole("button", { name: "See what is new" }).click();
  const headings = windowOf(page).getByRole("heading", { level: 3 });
  await expect(headings).toHaveCount(WHATS_NEW.length);
  await expect(headings.first()).toContainText(newest.title);
  await expect(headings.nth(1)).toContainText(older.title);
  const oldest = WHATS_NEW[WHATS_NEW.length - 1];
  if (!oldest) throw new Error("These tests need at least two What's new entries.");
  await expect(headings.last()).toContainText(oldest.title);

  await windowOf(page).getByRole("button", { name: "Got it" }).click();
  await expect(windowOf(page)).toBeHidden();
  expect((await seenOf(page)).seen_id).toBe(newest.id);
  await page.context().close();
});