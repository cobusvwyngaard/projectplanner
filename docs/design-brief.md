# Design brief for Claude Design

Paste this into Claude Design together with screenshots of the live planner
(light and dark, desktop and phone). Take them after the features in
docs/testing-findings.md items 7 to 9 are built, so the new screens are
included. This file is notes for the designer, not code.

## What this is

Shared Planner: a private planner for two people (more later), used on a
laptop and on a phone as a home-screen app. It is a shared **board** (a free
canvas of sticky notes and task cards joined by lines), a **List** of tasks,
an **Inbox** of captures (voice notes, typed text, uploads, emails) that
Claude turns into notes and tasks, an **Activity** history of who changed
what, and **Settings**. Newer parts: **Projects**, a **Feedback** button and
**notifications**.

The people who use it plan real life and work together, often in short
bursts on a phone. It should feel calm, warm and quick, not like corporate
project software.

## What I want from you

A more pleasing design of the whole app: a refined visual style, a clearer
layout and better small details, with a handful of screens designed in full:
Board, List, Inbox, the item panel (task and note), Projects, Settings, the
capture and feedback sheets, the sign-in page and the notification
permission prompt. Both light and dark, desktop and phone.

Give me, for each screen: the layout, the components and states (empty,
loading, error, selected, focused), and a short rationale. Then a design
system: colours, type scale, spacing, radii, shadows, icon style and motion,
written as tokens I can paste into code.

## Keep (these are decisions, not suggestions)

- **Pink accent** as the brand colour (current accent `#b0306a` on a pale
  pink background `#fbf1f4`, dark background `#1a1418`). You may refine the
  palette and the neutrals, but it stays recognisably pink, and the owner
  likes it.
- **Notes are sticky cards filled with their label colour**; labels are
  user-defined (name and colour) and carry no fixed meaning.
- **Claude's work is marked purple**, yellow is for notes that need
  attention, red is for danger, amber is for warnings. Those four meanings
  must stay distinct from the pink accent.
- The **board is a free canvas**: pan, zoom, drag cards, draw lines between
  cards. A dependency between tasks is an **arrow** from the task that comes
  first to the task that waits; a plain link is a line.
- Every change is **attributed** to a person (initials in a coloured
  circle) or to Claude. Attribution must stay visible and quiet.
- South African English in all text (colour, organise, dates like
  14 Oct 2026).

## Hard limits for whatever you design

- **Accessible**: text contrast at least 4.5:1 (3:1 for large text and for
  icons that carry meaning), visible focus rings, touch targets at least
  44 by 44 px on a phone, and everything usable by keyboard. Colour is never
  the only signal (arrows, icons and words back it up).
- **Light and dark** both, following the device setting.
- **Phone first for capture**: recording a voice note or leaving feedback is
  two taps from anywhere.
- **No external resources**: system fonts only, no web fonts, no CDNs, no
  external icon sets (inline SVG is fine), no images that need a server. No
  new frameworks: it is React with plain CSS, and the board uses React Flow.
- No dark patterns, no animation that gets in the way; respect reduced
  motion.

## Ideas to explore, not requirements

- A gentler board: softer shadows, more breathing room, clearer grouping,
  maybe subtle region or project backgrounds.
- Projects shown as coloured chips on cards and as a progress ring or bar on
  the Projects page.
- A friendlier Inbox, where each capture reads as a small card with the
  recording, the transcript and what Claude did with it.
- Empty states with a little personality (for example, "Every open task is
  on the board.").
- A notification that says clearly **who** added **what** and takes you
  straight to it.

## How the result comes back

Give me the design as annotated screens plus the token list. I will turn it
into coding prompts for an agent that edits the CSS and components, one
screen at a time, so each screen should be describable on its own and not
depend on a rebuild of everything.
