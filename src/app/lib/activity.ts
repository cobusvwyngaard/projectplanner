// The Activity view's filters and paging (SPEC 5): who (everyone, humans
// only, Claude only), person, run and a date range, turned into a
// GET /api/events query; pages of the feed merged as they load.

import { eventActor } from "../../shared/actors";
import type { EventsResponse, RunView } from "../../shared/api";
import { addDays } from "../../shared/dates";
import { formatDate, formatDue, localDate } from "../../shared/format";
import type { Id, LocalDate, PlannerEvent, Run, User } from "../../shared/types";
import type { EventsQuery } from "../api";

export type WhoFilter = "all" | "human" | "claude";

export const WHO_FILTERS: readonly { id: WhoFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "human", label: "Humans only" },
  { id: "claude", label: "Claude only" },
];

/** The most options (Everyone, each person, Claude) the segmented control holds; more use the Person select. */
export const SEGMENT_LIMIT = 4;

export interface PersonOption {
  /** "everyone", "claude" or the person's id */
  id: string;
  kind: "everyone" | "person" | "claude";
  /** The filters this option sets */
  who: WhoFilter;
  userId: Id | null;
}

/**
 * The options of the segmented control: Everyone, each person from the users list, then Claude.
 * Null when there are more than four, where the Person select takes over.
 */
export function personOptions(users: readonly Pick<User, "id">[]): readonly PersonOption[] | null {
  if (users.length + 2 > SEGMENT_LIMIT) return null;
  return [
    { id: "everyone", kind: "everyone", who: "all", userId: null },
    ...users.map((u): PersonOption => ({ id: u.id, kind: "person", who: "human", userId: u.id })),
    { id: "claude", kind: "claude", who: "claude", userId: null },
  ];
}

export function personOptionIsSelected(option: PersonOption, filters: Pick<ActivityFilters, "who" | "userId">): boolean {
  return option.who === filters.who && option.userId === filters.userId;
}

export interface ActivityFilters {
  who: WhoFilter;
  /** A person: their own actions and Claude's on their behalf (narrowed by `who`) */
  userId: Id | null;
  runId: Id | null;
  /** Local dates, inclusive; "" when not set */
  from: LocalDate | "";
  to: LocalDate | "";
}

export const NO_FILTERS: ActivityFilters = { who: "all", userId: null, runId: null, from: "", to: "" };

export const PAGE_SIZE = 50;

/** Why the date range cannot be used, or null when it is fine. */
export function rangeProblem(filters: Pick<ActivityFilters, "from" | "to">): string | null {
  if (filters.from !== "" && filters.to !== "" && filters.from > filters.to) {
    return "The start date must be on or before the end date.";
  }
  return null;
}

/** The /api/events query for these filters; `before` asks for the page after that seq. */
export function eventsQuery(filters: ActivityFilters, before?: number): EventsQuery {
  const query: EventsQuery = { limit: PAGE_SIZE };
  if (filters.who !== "all") query.actor = filters.who;
  if (filters.userId !== null) query.user_id = filters.userId;
  if (filters.runId !== null) query.run_id = filters.runId;
  if (filters.from !== "") query.from = filters.from;
  if (filters.to !== "") query.to = filters.to;
  if (before !== undefined) query.before = before;
  return query;
}

export function hasFilters(filters: ActivityFilters): boolean {
  return (
    filters.who !== "all" || filters.userId !== null || filters.runId !== null || filters.from !== "" || filters.to !== ""
  );
}

/** The loaded part of the feed, newest first. */
export interface Feed {
  events: PlannerEvent[];
  runs: ReadonlyMap<Id, Run>;
  titles: Readonly<Record<string, string>>;
  /** Seq to pass as `before` for the next page; null when everything is loaded */
  next: number | null;
}

function withRuns(runs: ReadonlyMap<Id, Run>, more: readonly Run[]): ReadonlyMap<Id, Run> {
  if (more.length === 0) return runs;
  const next = new Map(runs);
  for (const run of more) next.set(run.id, run);
  return next;
}

export function feedFrom(page: EventsResponse): Feed {
  return { events: page.events, runs: withRuns(new Map(), page.runs), titles: page.titles, next: page.next };
}

/** The next (older) page added to the end of the feed. */
export function appendPage(feed: Feed, page: EventsResponse): Feed {
  const known = new Set(feed.events.map((e) => e.id));
  return {
    events: [...feed.events, ...page.events.filter((e) => !known.has(e.id))],
    runs: withRuns(feed.runs, page.runs),
    titles: { ...feed.titles, ...page.titles },
    next: page.next,
  };
}

/**
 * The newest page fetched again (after a change arrived or a revert): new
 * events go on top and the older pages already loaded stay. When the new
 * page does not reach the events already shown (more than a page arrived in
 * between), it replaces the feed so there is no gap.
 */
export function refreshFeed(feed: Feed, page: EventsResponse): Feed {
  const newestShown = feed.events.reduce((max, e) => Math.max(max, e.seq), 0);
  const oldestFetched = page.events.reduce((min, e) => Math.min(min, e.seq), Number.POSITIVE_INFINITY);
  if (page.next !== null && oldestFetched > newestShown) return feedFrom(page);
  const byId = new Map(feed.events.map((e) => [e.id, e]));
  for (const e of page.events) byId.set(e.id, e);
  const events = [...byId.values()].sort((a, b) => b.seq - a.seq);
  return {
    events,
    runs: withRuns(feed.runs, page.runs),
    titles: { ...feed.titles, ...page.titles },
    // The oldest event shown is still the feed's, so its paging continues from there.
    next: feed.events.length > 0 ? feed.next : page.next,
  };
}

/** Runs (newest first) with an older page added; a run already shown is updated. */
export function appendRuns(shown: readonly RunView[], page: readonly RunView[]): RunView[] {
  const byId = new Map(shown.map((r) => [r.id, r]));
  for (const run of page) byId.set(run.id, run);
  return [...byId.values()].sort((a, b) => b.started_at.localeCompare(a.started_at) || b.id.localeCompare(a.id));
}

/** Moves by one person this close together (in minutes) read as one entry. */
const MOVE_GAP_MS = 5 * 60_000;

/** One row of the feed: a single event, or a run of card moves by one person. */
export type FeedEntry =
  | { kind: "event"; event: PlannerEvent }
  | {
      kind: "moves";
      /** The moves, newest first */
      events: PlannerEvent[];
      /** The cards moved, newest first, each once */
      cards: { type: "note" | "task"; id: Id }[];
    };

/** A move of a card that stays on the board: nothing but x and y changed, before and after. */
function isPlainMove(event: PlannerEvent): boolean {
  if (event.action !== "update" || (event.entity_type !== "note" && event.entity_type !== "task")) return false;
  const { before, after } = event;
  if (before === null || after === null) return false;
  const fields = Object.keys(after);
  return fields.length > 0 && fields.every((f) => f === "x" || f === "y") && before.x !== null && after.x !== null;
}

function sameActor(a: PlannerEvent, b: PlannerEvent): boolean {
  const first = eventActor(a);
  const second = eventActor(b);
  return first.kind === second.kind && first.user_id === second.user_id;
}

function closeInTime(a: PlannerEvent, b: PlannerEvent): boolean {
  return Math.abs(new Date(a.ts).getTime() - new Date(b.ts).getTime()) <= MOVE_GAP_MS;
}

/**
 * The feed's rows. Consecutive plain moves of cards by the same person, each within five minutes of
 * the one before, become one "moved N cards" row when they touch at least two different cards.
 */
export function feedEntries(events: readonly PlannerEvent[]): FeedEntry[] {
  const entries: FeedEntry[] = [];
  let run: PlannerEvent[] = [];
  const flush = () => {
    const cards: { type: "note" | "task"; id: Id }[] = [];
    for (const move of run) {
      const type = move.entity_type;
      if ((type === "note" || type === "task") && !cards.some((c) => c.type === type && c.id === move.entity_id)) {
        cards.push({ type, id: move.entity_id });
      }
    }
    if (cards.length >= 2) entries.push({ kind: "moves", events: run, cards });
    else for (const event of run) entries.push({ kind: "event", event });
    run = [];
  };
  for (const event of events) {
    const last = run[run.length - 1];
    if (isPlainMove(event) && (last === undefined || (sameActor(last, event) && closeInTime(last, event)))) {
      run.push(event);
      continue;
    }
    flush();
    if (isPlainMove(event)) run.push(event);
    else entries.push({ kind: "event", event });
  }
  flush();
  return entries;
}

/** The time of a row: that of its newest event. */
export function entryTime(entry: FeedEntry): string {
  return entry.kind === "event" ? entry.event.ts : (entry.events[0]?.ts ?? "");
}

export interface DayGroup {
  /** The local date, or "" when a time could not be read */
  day: string;
  heading: string;
  entries: FeedEntry[];
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** "Today", "Yesterday", or "Sunday 13 Dec" (with the year when it is not this one). */
export function dayHeading(day: string, today: string): string {
  if (day === "") return "Earlier";
  if (day === today) return "Today";
  if (day === addDays(today, -1)) return "Yesterday";
  const [year, month, date] = day.split("-").map(Number);
  const weekday = WEEKDAYS[new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, date ?? 1)).getUTCDay()] ?? "";
  return `${weekday} ${formatDue(day, today)}`;
}

/** The rows under a heading for each local day, newest first. */
export function groupByDay(entries: readonly FeedEntry[], today: string): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const entry of entries) {
    const day = localDate(entryTime(entry)) ?? "";
    const last = groups[groups.length - 1];
    if (last?.day === day) last.entries.push(entry);
    else groups.push({ day, heading: dayHeading(day, today), entries: [entry] });
  }
  return groups;
}

/** The date button's words: "All dates", "Last 7 days" or the range chosen. */
export function dateRangeLabel(filters: Pick<ActivityFilters, "from" | "to">, today: string): string {
  const { from, to } = filters;
  if (from === "" && to === "") return "All dates";
  if (from === addDays(today, -6) && to === today) return "Last 7 days";
  if (from !== "" && to !== "") return `${formatDate(from)} to ${formatDate(to)}`;
  return from !== "" ? `From ${formatDate(from)}` : `Until ${formatDate(to)}`;
}