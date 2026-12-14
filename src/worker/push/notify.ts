// When and what to push (docs/testing-findings.md item 9). After a batch of
// changes has committed, one notification goes to every device of every person
// except the one who made the change, when the batch created a task, note or
// project, or when a capture arrived. Edits, moves, ticking off and archiving
// send nothing. Claude acting for a person counts as that person's connection:
// the others are told, and so is that person, who did not make the change.
//
// The work runs from waitUntil, after the write has answered, so a failed push
// can never fail or delay it. The text is built from titles that the push
// services only ever see encrypted; nothing here is logged.

import type { Actor } from "../mutate/actor";
import type { MutationResult } from "../mutate/index";
import { recipientDevices } from "./devices";
import { sendToDevices, vapidKeys, type PushEnv, type PushMessage } from "./send";

/** Devices notified for one batch: the free plan allows 50 subrequests, and a retry doubles the sends. */
export const MAX_DEVICES_PER_BATCH = 20;

/** Notification titles are cut at about this many characters. */
export const MAX_TITLE_CHARS = 80;

const APP_NAME = "Shared Planner";

/** Tell the right people about a batch that has just committed. Never throws and never waits. */
export type Announce = (actor: Actor, results: readonly MutationResult[]) => void;

type ItemEntity = "task" | "note" | "project";

const ITEM_NOUN: Readonly<Record<ItemEntity, string>> = { task: "a task", note: "a note", project: "a project" };
const CAPTURE_NOUN: Readonly<Record<string, string>> = {
  voice: "voice note",
  email: "email",
  text: "text note",
  file: "file",
};

function isItem(entity: string): entity is ItemEntity {
  return entity === "task" || entity === "note" || entity === "project";
}

/** Cut a title at about 80 characters, never in the middle of a character. */
function clip(title: string): string {
  const chars = [...title.trim()];
  return chars.length <= MAX_TITLE_CHARS ? chars.join("") : `${chars.slice(0, MAX_TITLE_CHARS - 1).join("")}…`;
}

function titleOf(result: MutationResult): string {
  const value = result.entity === "project" ? result.row.name : result.row.title;
  return typeof value === "string" ? value : "";
}

/** What the batch says, or null when it made nothing worth a notification. */
export function messageFor(actor: Actor, results: readonly MutationResult[], actorName: string): PushMessage | null {
  const created = results.filter((r) => r.event?.action === "create");
  const who = `${actor.kind}-${actor.userId ?? "none"}`;
  const items = created.filter((r) => isItem(r.entity));
  const [first] = items;
  if (first && isItem(first.entity)) {
    if (items.length > 1) {
      return { title: APP_NAME, body: `${actorName} added ${items.length} items`, tag: `${who}-items`, url: "/board" };
    }
    const url = first.entity === "project" ? "/projects" : `/board?item=${first.entity}:${first.id}`;
    return {
      title: APP_NAME,
      body: `${actorName} added ${ITEM_NOUN[first.entity]}: ${clip(titleOf(first))}`,
      tag: `${who}-${first.entity}`,
      url,
    };
  }
  const capture = created.find((r) => r.entity === "capture");
  if (capture) {
    const noun = CAPTURE_NOUN[String(capture.row.kind)] ?? "capture";
    return { title: APP_NAME, body: `New ${noun} in the Inbox`, tag: `${who}-capture`, url: "/inbox" };
  }
  return null;
}

async function actorNameOf(db: D1Database, actor: Actor): Promise<string> {
  if (actor.kind === "claude") return "Claude";
  if (actor.userId === null) return "Someone";
  const user = await db.prepare(`SELECT display_name FROM users WHERE id = ?`).bind(actor.userId).first<{ display_name: string }>();
  return user?.display_name ?? "Someone";
}

async function notify(env: PushEnv, actor: Actor, results: readonly MutationResult[]): Promise<void> {
  try {
    const message = messageFor(actor, results, await actorNameOf(env.DB, actor));
    if (!message) return;
    // Claude's change is not the person's own, so only a human actor is left out.
    const except = actor.kind === "human" ? actor.userId : null;
    await sendToDevices(env, await recipientDevices(env.DB, except, MAX_DEVICES_PER_BATCH), message);
  } catch (err) {
    console.error(`push: could not notify (${err instanceof Error ? err.name : "error"})`);
  }
}

/**
 * Build the function a write path calls once its batch has committed.
 * `waitUntil` keeps the work alive after the answer has gone out. Without both
 * VAPID keys, or when the batch made nothing new, it does nothing at all.
 */
export function announcer(env: PushEnv, waitUntil: (work: Promise<void>) => void): Announce {
  return (actor, results) => {
    if (!vapidKeys(env)) return;
    if (!results.some((r) => r.event?.action === "create")) return;
    waitUntil(notify(env, actor, results));
  };
}
