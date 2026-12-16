// The release notes shown in the "What's new" window. Written by hand, newest
// first. Add an entry here for every change people can see, before merging
// (docs/project-manager.md). Each point is one plain sentence for the people
// who use the planner: no file names, no jargon.

export interface WhatsNewEntry {
  /** Stable and unique: the date, with -2 for a second entry on the same day. What the server remembers as "seen". */
  id: string;
  /** YYYY-MM-DD. */
  date: string;
  title: string;
  points: readonly string[];
}

export const WHATS_NEW: readonly WhatsNewEntry[] = [
  {
    id: "2026-12-16",
    date: "2026-12-16",
    title: "A clearer board",
    points: [
      "The board now has lanes: Waiting, Ready, Doing and Done. Where a task sits is worked out from what depends on what.",
      "Doing is something you set yourself, when you start a task.",
      "Hold a card to move it. You can also use the menu on the card, or the keyboard.",
      "Choose Show chain on a card's menu to see what a task waits for and what waits for it. Use Previous and Next to step along it.",
      "Press / or Ctrl+K to jump straight to any task or note.",
      "The Sequence view shows the order of the work, and the Map is still there for laying things out freely.",
    ],
  },
  {
    id: "2026-12-15-2",
    date: "2026-12-15",
    title: "A code at every open",
    points: [
      "The planner now asks for a code each time it is opened, after you sign in.",
      "There is a Lock button at the bottom of the menu, and in the menu on your picture on a phone, to lock it again straight away.",
    ],
  },
  {
    id: "2026-12-15",
    date: "2026-12-15",
    title: "A new look",
    points: [
      "The planner has a new look, in both light and dark.",
      "On a computer the menu is a sidebar, and on a phone it is the bar at the bottom. On a phone, Projects, Settings and Feedback are now in the menu on your picture.",
      "Capture now opens a sheet, where you can record, type or add a file.",
      "The date of the last update is now at the bottom of Settings.",
      "The board shows only who a note or task is assigned to, and a small purple star when the planner's AI helper is involved. Who changed what is shown in the item and in Activity.",
    ],
  },
  {
    id: "2026-12-14",
    date: "2026-12-14",
    title: "Arrows, projects, feedback and notifications",
    points: [
      "Task dependencies are drawn as arrows from the task that comes first to the one that waits for it, and a task that is waiting says so on its card.",
      "Projects group tasks, and each project has its own page.",
      "Every task in a project shows a coloured chip, and the board and the list have a project filter.",
      "A Feedback button (at the bottom on a phone) lets you send text or a voice note.",
      "You can switch notifications on in Settings to hear when someone else adds something new.",
      "The date of the last update is shown beside the title.",
    ],
  },
  {
    id: "2026-10-22",
    date: "2026-10-22",
    title: "A new colour scheme",
    points: [
      "The planner is now pink, in both light and dark.",
      "The sign-in page can show the phrase while you type it.",
    ],
  },
];
