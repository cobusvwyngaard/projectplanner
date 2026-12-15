// The Feedback button: text and voice feedback, the list in Settings, and the
// feedback.md export with its "I have saved it in the repo" confirmation.

import { readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { bootstrap, signIn, signedInPage, unique } from "./helpers";

const SENT = "Thank you. Your feedback was sent.";

function feedbackButton(page: Page) {
  return page.locator(".sidebar").getByRole("button", { name: "Send feedback" });
}

function sheet(page: Page) {
  return page.getByRole("dialog", { name: "Feedback" });
}

test("send text feedback from the sidebar; Activity says so without the text", async ({ page }) => {
  await signIn(page, 1);
  await page.goto("/board");
  await feedbackButton(page).click();
  const text = unique("The board feels cramped");
  await sheet(page).getByLabel("Your feedback").fill(text);
  await sheet(page).getByRole("button", { name: "Send feedback", exact: true }).click();
  await expect(page.getByText(SENT)).toBeVisible();
  await expect(sheet(page)).toBeHidden();

  // Nothing else changes: the Inbox has no capture for it.
  await page.goto("/inbox");
  await expect(page.locator(".capture-card").filter({ hasText: text })).toHaveCount(0);

  await page.goto("/activity");
  await expect(page.locator(".event").filter({ hasText: "left feedback" }).first()).toBeVisible();
  await expect(page.getByText(text)).toHaveCount(0);
});

test("the capture sheet leads to the feedback sheet and back", async ({ page }) => {
  await signIn(page, 1);
  await page.goto("/board");
  await page.getByRole("button", { name: "Capture", exact: true }).click();
  const capture = page.getByRole("dialog", { name: "Capture" });
  await capture.getByRole("button", { name: "Cancel" }).click();
  await capture.getByRole("button", { name: "Feedback about the app" }).click();
  await expect(capture).toBeHidden();
  await expect(sheet(page)).toBeVisible();
  await sheet(page).getByRole("button", { name: "Back to Capture" }).click();
  await expect(sheet(page)).toBeHidden();
  await expect(capture).toBeVisible();
  await expect(capture.getByRole("button", { name: "Tap to record" })).toBeVisible();
});

test("send voice feedback with the mock transcriber", async ({ page }) => {
  await signIn(page, 1);
  await page.goto("/list");
  await feedbackButton(page).click();
  await sheet(page).getByRole("button", { name: "Record", exact: true }).click();
  await sheet(page).getByRole("button", { name: "Start recording" }).click();
  await expect(sheet(page).locator(".record-timer")).toBeVisible();
  await page.waitForTimeout(1500);
  await sheet(page).getByRole("button", { name: "Stop recording" }).click();
  await expect(sheet(page).getByText("Recording ready.")).toBeVisible();
  await sheet(page).getByRole("button", { name: "Send feedback", exact: true }).click();
  await expect(page.getByText(SENT)).toBeVisible({ timeout: 30_000 });

  await page.goto("/settings");
  const row = page.locator(".feedback-row").filter({ has: page.locator("audio") }).first();
  await expect(row).toContainText("Mock transcript", { timeout: 30_000 });
  await expect(row).toContainText("/list");
});

test("on a phone Feedback is in the avatar menu, not in the bottom bar", async ({ browser }) => {
  const { context, page } = await signedInPage(browser, 1, {
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 3,
  });
  await page.goto("/list");
  await expect(feedbackButton(page)).toHaveCount(0);
  await expect(page.getByRole("navigation", { name: "Main" }).getByRole("button", { name: "Feedback" })).toHaveCount(0);
  await page.locator(".app-header").getByRole("button", { name: /^Signed in as/ }).click();
  await page.getByRole("menuitem", { name: "Feedback" }).click();
  await expect(sheet(page)).toBeVisible();
  await sheet(page).getByLabel("Your feedback").fill(unique("Phone feedback"));
  await sheet(page).getByRole("button", { name: "Send feedback", exact: true }).click();
  await expect(page.getByText(SENT)).toBeVisible();
  await context.close();
});

test("the list shows both, the export has the fixed format and confirming marks them saved", async ({ page }) => {
  await signIn(page, 1);
  const initials = (await bootstrap(page)).me.initials;
  const typed = unique("Please add a dark mode");
  const sentText = await page.request.post("/api/feedback", { multipart: { kind: "text", text: typed, page: "/board" } });
  expect(sentText.status()).toBe(201);
  const sentVoice = await page.request.post("/api/feedback", {
    multipart: {
      kind: "voice",
      page: "/inbox",
      file: { name: "note.webm", mimeType: "audio/webm", buffer: Buffer.from([1, 2, 3, 4]) },
    },
  });
  expect(sentVoice.status()).toBe(201);

  await page.goto("/settings");
  const textRow = page.locator(".feedback-row").filter({ hasText: typed });
  await expect(textRow).toBeVisible();
  await expect(textRow).toContainText("New");
  await expect(textRow).toContainText("/board");
  await expect(textRow).toContainText(initials);
  const voiceRow = page.locator(".feedback-row").filter({ has: page.locator("audio") }).filter({ hasText: "/inbox" });
  await expect(voiceRow).toContainText("Mock transcript", { timeout: 30_000 });

  // Mark one done with a note, then reopen it.
  await textRow.getByRole("button", { name: "Mark done" }).click();
  await textRow.getByLabel("Note (optional)").fill("Planned for later");
  await textRow.getByRole("button", { name: "Mark done" }).click();
  await expect(textRow).toContainText("Done");
  await expect(textRow).toContainText("Planned for later");
  await textRow.getByRole("button", { name: "Reopen" }).click();
  await expect(textRow).toContainText("New");
  await expect(textRow).not.toContainText("Planned for later");

  // Download feedback.md.
  const downloading = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download feedback.md" }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("feedback.md");
  const path = await download.path();
  const file = readFileSync(path, "utf8");
  const heading = "## FB-[0-9A-Z]{26} · \\d{1,2} [A-Z][a-z]{2} \\d{4} · " + initials;
  expect(file).toMatch(new RegExp(`${heading} · /board\\nStatus: new\\n${typed}\\nAudio: no\\n`));
  expect(file).toMatch(new RegExp(`${heading} · /inbox\\nStatus: new\\nMock transcript[^\\n]*\\nAudio: yes\\n`));
  expect(file.endsWith("\n")).toBe(true);

  // Until it is confirmed, nothing changes.
  await expect(textRow).toContainText("New");
  await page.getByRole("button", { name: "I have saved it in the repo" }).click();
  await expect(textRow).toContainText("Saved in the repo");
  await expect(voiceRow).toContainText("Saved in the repo");
  await expect(page.getByRole("button", { name: "Download feedback.md" })).toBeDisabled();
});
