// The release notes shown in the "What's new" window. Written by hand, newest
// first. Add an entry here for every change people can see, before merging
// (docs/project-manager.md). Each point is one plain sentence for the people
// who use the planner: no file names, no jargon.

export interface WhatsNewEntry {
  /** Stable and unique; what the server remembers as "seen". */
  id: string;
  /** YYYY-MM-DD. */
  date: string;
  title: string;
  points: readonly string[];
}

export const WHATS_NEW: readonly WhatsNewEntry[] = [
  {
    id: "2026-12-14-arrows-projects-feedback-notifications",
    date: "2026-12-14",
    title: "Arrows, projects, feedback and notifications",
    points: [
      "Task dependencies are drawn as arrows from the task that comes first to the one that waits for it.",
      "A task that is waiting for another says so on its card.",
      "Projects group tasks, and each project has its own page.",
      "Every task in a project shows a coloured chip, and the board and the list have a project filter.",
      "A Feedback button (at the bottom on a phone) lets you send text or a voice note.",
      "You can switch notifications on in Settings to hear when someone else adds something new.",
      "The date of the last update is shown beside the title.",
    ],
  },
  {
    id: "2026-10-22-new-colour-scheme",
    date: "2026-10-22",
    title: "A new colour scheme",
    points: [
      "The planner is now pink, in both light and dark.",
      "The sign-in page can show the phrase while you type it.",
    ],
  },
];
