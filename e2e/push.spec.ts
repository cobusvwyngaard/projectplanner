// Settings › Notifications: the switch registers this device, the list shows
// it and Remove deletes it. The browser's permission is granted through the
// context and its PushManager is a stub, so nothing contacts a push service.
// What a notification shows is covered by test/unit/sw-push.test.ts.

import { expect, test } from "@playwright/test";
import type { PushStateResponse } from "../src/shared/api";
import { api, signIn, unique } from "./helpers";

test("the notifications switch registers a device, the list shows it and Remove deletes it", async ({ page, context }) => {
  await context.grantPermissions(["notifications"]);
  const endpoint = `https://fcm.googleapis.com/fcm/send/${unique("e2e").replace(/\W/g, "-")}`;
  await page.addInitScript((address) => {
    // A valid P-256 public key and auth secret (the RFC 8291 example), so the Worker accepts them.
    const keys = {
      p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
      auth: "BTBZMqHH6r4Tts7J_aSIgg",
    };
    let current: unknown = null;
    const subscription = {
      endpoint: address,
      toJSON: () => ({ endpoint: address, keys }),
      unsubscribe: async () => {
        current = null;
        return true;
      },
    };
    const manager = {
      getSubscription: async () => current,
      subscribe: async () => {
        current = subscription;
        return subscription;
      },
    };
    Object.defineProperty(ServiceWorkerRegistration.prototype, "pushManager", { configurable: true, get: () => manager });
  }, endpoint);

  await signIn(page, 1);
  await page.goto("/settings");
  const section = page.locator("section", { has: page.getByRole("heading", { name: "Notifications" }) });
  const toggle = section.getByRole("switch", { name: "Notifications on this device" });

  await expect(section.getByText("On iPhone and iPad, notifications only arrive in the planner added to the Home Screen (iOS 16.4 or later).")).toBeVisible();
  await expect(toggle).toBeEnabled();
  await expect(toggle).toHaveAttribute("aria-checked", "false");
  await expect(section.getByRole("button", { name: "Send a test" })).toBeDisabled();
  expect((await api<PushStateResponse>(page, "GET", "/api/push")).devices).toHaveLength(0);

  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-checked", "true");
  const device = section.locator(".session-row");
  await expect(device).toHaveCount(1);
  await expect(device).toContainText("This device");
  await expect(section.getByRole("button", { name: "Send a test" })).toBeEnabled();
  const state = await api<PushStateResponse>(page, "GET", "/api/push");
  expect(state.devices).toHaveLength(1);
  // The server never says where or how to reach the device.
  expect(JSON.stringify(state)).not.toContain(endpoint);

  // It is still on after a reload: this browser remembers which device it is.
  await page.reload();
  await expect(section.getByRole("switch", { name: "Notifications on this device" })).toHaveAttribute("aria-checked", "true");

  await section.getByRole("button", { name: "Remove" }).click();
  await expect(section.locator(".session-row")).toHaveCount(0);
  await expect(section.getByRole("switch", { name: "Notifications on this device" })).toHaveAttribute("aria-checked", "false");
  expect((await api<PushStateResponse>(page, "GET", "/api/push")).devices).toHaveLength(0);
});
