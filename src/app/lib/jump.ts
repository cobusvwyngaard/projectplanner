// Jump (docs/board-redesign.md section 2.7): find a task or note by its title
// and go to it. Words in any order, any case; a title with a word that starts
// with every typed word comes first. The last five visited items ("Recent") are
// kept as item keys (kind:id) only, never titles: in memory, and in local
// storage under one namespaced key so they survive a reload.

import type { ItemRef, NoteView, TaskView } from "../../shared/types";
import { itemKey, noteTitle, parseItemKey, taskTitle } from "./items";

/** The one local-storage key; it holds a list of item keys. */
export const RECENT_KEY = "planner.jump.recent";

/** How many visited items are remembered. */
export const RECENT_LIMIT = 5;

/** How many matches each group shows. */
export const RESULT_LIMIT = 8;

export interface JumpEntry {
  ref: ItemRef;
  title: string;
  /** A task that is done */
  done: boolean;
}

export interface JumpResults {
  /** Remembered items still on the board (all of them for an empty search, only the matching ones otherwise) */
  recent: JumpEntry[];
  tasks: JumpEntry[];
  notes: JumpEntry[];
}

export interface JumpItems {
  tasks: ReadonlyMap<string, TaskView>;
  notes: ReadonlyMap<string, NoteView>;
}

/** The visited items with this one first, without repeats, at most RECENT_LIMIT. */
export function rememberVisit(keys: readonly string[], ref: ItemRef): string[] {
  const key = itemKey(ref);
  return [key, ...keys.filter((k) => k !== key)].slice(0, RECENT_LIMIT);
}

function isKeyList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === "string" && parseItemKey(v) !== null);
}

let recent: string[] | null = null;

/** The visited item keys, newest first. */
export function recentKeys(): readonly string[] {
  if (recent === null) {
    recent = [];
    try {
      const raw = window.localStorage.getItem(RECENT_KEY);
      const value: unknown = raw === null ? [] : JSON.parse(raw);
      if (isKeyList(value)) recent = value.slice(0, RECENT_LIMIT);
    } catch {
      // No storage, or text that is not ours: start empty.
    }
  }
  return recent;
}

/** Remember that an item was opened. */
export function recordVisit(ref: ItemRef): void {
  recent = rememberVisit(recentKeys(), ref);
  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(recent));
  } catch {
    // Not remembered after a reload; the list still works until then.
  }
}

/** For tests: forget the in-memory list so the next read starts from storage. */
export function resetRecent(): void {
  recent = null;
}

const wordsOf = (text: string): string[] => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);

/**
 * 0 when every typed word starts a word of the title, 1 when each only occurs
 * somewhere in it, null when a typed word does not occur at all.
 */
function matchRank(title: string, typed: readonly string[]): 0 | 1 | null {
  const lower = title.toLowerCase();
  if (!typed.every((w) => lower.includes(w))) return null;
  const titleWords = wordsOf(title);
  return typed.every((w) => titleWords.some((t) => t.startsWith(w))) ? 0 : 1;
}

function entryOf(ref: ItemRef, items: JumpItems): JumpEntry | null {
  if (ref.type === "task") {
    const row = items.tasks.get(ref.id);
    return row && row.archived_at === null ? { ref, title: taskTitle(row), done: row.status === "done" } : null;
  }
  const row = items.notes.get(ref.id);
  return row && row.archived_at === null ? { ref, title: noteTitle(row), done: false } : null;
}

/** What Jump lists for the typed text; `recentItems` are item keys, newest first. */
export function jumpSearch(query: string, items: JumpItems, recentItems: readonly string[]): JumpResults {
  const typed = wordsOf(query);
  const remembered = recentItems.flatMap((key) => {
    const ref = parseItemKey(key);
    return ref ? (entryOf(ref, items) ?? []) : [];
  });
  if (typed.length === 0) return { recent: remembered, tasks: [], notes: [] };

  const ranked = (list: readonly JumpEntry[]) =>
    list.flatMap((entry) => {
      const rank = matchRank(entry.title, typed);
      return rank === null ? [] : [{ entry, rank }];
    });
  const recentMatches = ranked(remembered).map((m) => m.entry);
  const shown = new Set(recentMatches.map((e) => itemKey(e.ref)));

  const all = (kind: "task" | "note"): JumpEntry[] => {
    const rows = kind === "task" ? [...items.tasks.keys()] : [...items.notes.keys()];
    return rows.flatMap((id) => entryOf({ type: kind, id }, items) ?? []).filter((e) => !shown.has(itemKey(e.ref)));
  };
  const group = (kind: "task" | "note") =>
    ranked(all(kind))
      .sort((a, b) => a.rank - b.rank || Number(a.entry.done) - Number(b.entry.done) || a.entry.title.localeCompare(b.entry.title))
      .slice(0, RESULT_LIMIT)
      .map((m) => m.entry);
  return { recent: recentMatches, tasks: group("task"), notes: group("note") };
}
