// Settings › Notifications helpers (src/app/lib/push.ts).

import { describe, expect, it } from "vitest";
import {
  adderOfNewItem,
  applicationServerKey,
  deviceName,
  mayAskForNotifications,
  permissionProblem,
  pushSupported,
  type PromptFacts,
} from "../../src/app/lib/push";
import type { ActorRef, NoteView, Provenance } from "../../src/shared/types";
import { ME, OTHER, T0, task } from "./app-fixtures";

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

describe("the in-app notification prompt", () => {
  const ready: PromptFacts = { serverReady: true, supported: true, permission: "default", subscribed: false, answered: false };

  it("may ask only a device that can be asked, has not been asked and is not subscribed", () => {
    expect(mayAskForNotifications(ready)).toBe(true);
    expect(mayAskForNotifications({ ...ready, serverReady: false })).toBe(false);
    expect(mayAskForNotifications({ ...ready, supported: false })).toBe(false);
    expect(mayAskForNotifications({ ...ready, permission: "granted" })).toBe(false);
    expect(mayAskForNotifications({ ...ready, permission: "denied" })).toBe(false);
    expect(mayAskForNotifications({ ...ready, subscribed: true })).toBe(false);
    expect(mayAskForNotifications({ ...ready, answered: true })).toBe(false);
  });

  const human = (user_id: string): ActorRef => ({ kind: "human", user_id });
  const prov = (created_by: ActorRef): Provenance => ({ created_by, created_at: T0, changed_by: created_by, changed_at: T0 });
  const state = (...items: { id: string; by: ActorRef | null }[]) => ({
    notes: new Map<string, NoteView>(),
    tasks: new Map(items.map((i) => [i.id, task({ id: i.id, prov: i.by === null ? null : prov(i.by) })])),
  });

  it("names the other person who added something that was not on screen before", () => {
    const known = new Set(["T1"]);
    expect(adderOfNewItem(known, state({ id: "T1", by: human(OTHER.id) }), ME.id)).toBeNull();
    expect(adderOfNewItem(known, state({ id: "T1", by: human(OTHER.id) }, { id: "T2", by: human(OTHER.id) }), ME.id)).toBe(OTHER.id);
  });

  it("ignores what the person added themselves, what Claude added and items with no history", () => {
    const known = new Set<string>();
    expect(adderOfNewItem(known, state({ id: "T1", by: human(ME.id) }), ME.id)).toBeNull();
    expect(adderOfNewItem(known, state({ id: "T2", by: { kind: "claude", user_id: OTHER.id } }), ME.id)).toBeNull();
    expect(adderOfNewItem(known, state({ id: "T3", by: null }), ME.id)).toBeNull();
  });
});
