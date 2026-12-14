// Settings › Notifications helpers (src/app/lib/push.ts).

import { describe, expect, it } from "vitest";
import { applicationServerKey, deviceName, permissionProblem, pushSupported } from "../../src/app/lib/push";

describe("push helpers", () => {
  it("names each kind of device in plain words", () => {
    expect(deviceName("ios")).toBe("iPhone or iPad");
    expect(deviceName("android")).toBe("Android phone or tablet");
    expect(deviceName("desktop")).toBe("Computer");
    expect(deviceName("other")).toBe("Other device");
  });

  it("turns the server's base64url public key into the bytes the browser wants", () => {
    // 0x04 followed by 64 bytes, as an uncompressed P-256 point is.
    const bytes = Uint8Array.from({ length: 65 }, (_, i) => (i === 0 ? 4 : i));
    const text = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    expect(Array.from(applicationServerKey(text))).toEqual(Array.from(bytes));
  });

  it("needs service workers, push and notifications", () => {
    const withWorker = { serviceWorker: {} };
    expect(pushSupported({ navigator: withWorker, PushManager: {}, Notification: {} })).toBe(true);
    expect(pushSupported({ navigator: withWorker, Notification: {} })).toBe(false);
    expect(pushSupported({ navigator: withWorker, PushManager: {} })).toBe(false);
    expect(pushSupported({ navigator: {}, PushManager: {}, Notification: {} })).toBe(false);
  });

  it("explains a refused permission, and nothing when it was granted", () => {
    expect(permissionProblem("granted")).toBeNull();
    expect(permissionProblem("denied")).toContain("blocked");
    expect(permissionProblem("default")).toContain("did not give permission");
  });
});
