# Board redesign: structure with flexibility (15 Dec 2026)

Owner request: the free-flowing board is confusing. Keep flexibility, add structure, make dependencies clearly visible, and make it easy to move through things in a logical order.

## Status (16 Dec 2026)

All five phases are built and merged locally; the owner has not yet used it on a real phone.

- **Built:** stages, `doing_at` and `rank` with `taskStage` and `rankBetween` (section 3); the view switcher with Lanes (default), Sequence and Map in the address as `?view=` (2.1); lanes and project rows, the card and its menu, Notes drawer and filters (2.2 to 2.4); touch and mouse drag with hold-to-pick-up, lane-tab drops and auto-scroll, plus the menu and keyboard alternatives (2.0); chain highlight, wide-screen arrows, the phone Chain sheet, Previous and Next, the keyboard, Ready now and the shortcuts (2.5); the Sequence view, as a vertical list on a phone and a diagram on a wide screen (2.6); Jump with recents and **Show in Map** from a task card, the Jump result and the Notes drawer (2.7); a polish and accessibility pass (phase 5); the "A clearer board" entry in What's new.
- **Not built:** the Previous and Next buttons in the item panel's Linked section (2.5). Previous and Next are in the chain bar on a wide screen and in the Chain sheet on a phone, and `[` and `]` step along the chain from the keyboard. The panel's Linked section keeps its Waits for, Needed for and Related groups only. Add the buttons to the panel if the owner misses them.
- **Still to do:** a drag test on a real phone (iOS and Android). The emulated tests prove the logic, not the feel; section 6's first risk stays open until then. Also to watch: how the chain dimming, numbering and Previous and Next are used (the last risk in section 6).

Owner decisions (15 Dec 2026):
0. **The phone is the main interface.** Design and test the phone first; the desktop is the same design given more room. **Drag to reorder stays, including by touch.**
1. The main Board becomes **lanes**. The free canvas stays, as a separate **Map** view for notes and loose thinking.
2. Tasks get a **Doing** stage that a person sets by hand, in addition to stages worked out from dependencies.

## 1. What the research says (summary)

Four research passes (structure and views, dependency display, navigation, an audit of this code). They used web search summaries, not full pages, so treat details as guidance, not gospel. Where nothing was found, the item below is marked **our own design, to be tested**.

- One data set, several views (GitHub Projects, Notion). Structure lives in fields, not in where something sits on a canvas.
- A lane or column is the value of a field: dragging into a lane changes the field, so layout and data cannot drift apart (GitHub Projects).
- Free ordering inside a lane is the flexibility layer.
- Show "blocked" on the item itself, worked out from the dependencies, never a flag people must maintain (Linear, Taskwarrior, OmniFocus). A "Waits for" text badge is the always-visible signal, with an icon and a dashed border, never colour alone (WCAG 1.4.1).
- Edge crossings are the biggest cause of unreadable graphs (graph-drawing studies). So do not draw every arrow on the main board: draw arrows for the **selected task's chain** only, and show the full graph in a separate, layered Sequence view.
- A "Ready now" filter answers "what can I do next" with no graph (Taskwarrior, OmniFocus).
- Dependencies stay advisory: warn, never lock. Circles are refused at entry (already so).
- Navigation: fit-all and zoom-to-selection as a reliable reset; jump-to search that lands on the item; named regions as landmarks; recents; never rearrange what people placed without them asking (mental map).
- On a phone, a list-first layout with the board as the secondary view. Here: one lane at a time with a lane tab strip.
- **Our own design, to be tested:** following a chain with previous/next, the numbered chain order, and dimming everything outside the chain.

## 2. The design

### 2.0 Phone first

- Every screen is designed at 390 px wide first, with one hand in mind: the things used most (lane tabs, the Jump button, the card menu, Done) sit in the lower two thirds of the screen; the view switcher and filters sit in a slim header. Touch targets are at least 44 px. The item panel is a bottom sheet.
- The desktop shows more at once (all four lanes side by side, rows, a side panel), but it is the same components and the same behaviour.
- Playwright tests for the Lanes board run with a phone viewport and touch emulation first, then at desktop width.
- **Touch drag** (no new dependency; pointer events, written once and shared by phone and mouse):
  - Press and hold a card for about 250 ms to pick it up (a short move before that scrolls the page as normal, so scrolling is never hijacked). The picked-up card lifts (shadow, slight scale), and the rest of the lane makes room as it moves.
  - Drag up or down in the lane to reorder. The lane scrolls on its own when the finger is near its top or bottom edge.
  - Drag to a **lane tab** at the top, or to the left or right edge of the screen, to move to that lane: hovering over a tab for about 400 ms switches the visible lane while still holding the card, and releasing drops it at the top of that lane. Dropping on Waiting is refused (it is derived) with the hint shown.
  - Dropping on Done marks it done (the existing warning if it waits). Cancel by dropping outside or pressing Escape on a keyboard; an Undo toast follows every move.
  - A short vibration on pick-up and drop where the device supports it (`navigator.vibrate`); never required.
  - The same pointer code runs for a mouse on a desktop, with no hold delay.
  - **Always an alternative to dragging** (accessibility and reliability): the card menu has Start / Back to Ready / Done, Move up, Move down, Move to top; and on a keyboard the arrow keys with a modifier move a picked card. Drag is never the only way.

### 2.1 Views

The Board page gets a view switcher (a segmented control, kept in the URL as `?view=`):

| View | What it is |
|---|---|
| **Lanes** (default) | Tasks in lanes by stage, rows by project. |
| **Sequence** | Dependencies as a layered left-to-right diagram, per project. |
| **Map** | The existing free canvas (notes, tasks, links), unchanged except that it moves here. |

The sidebar and phone bar are unchanged (still one "Board" entry). Existing links to `/board` open Lanes; the Map is `/board?view=map`.

### 2.2 Stages (the lanes)

Left to right, in the order work flows:

1. **Waiting**: open, not Doing, and has at least one open, non-archived prerequisite (derived, as today).
2. **Ready**: open, not Doing, nothing open in front of it (derived).
3. **Doing**: a person says they have started it (stored: `doing_at`).
4. **Done**: done (as today). Shows the last 7 days, with "Show older".

Rules:
- Stage is worked out by one shared pure function `taskStage(task, openPrerequisites)` used by the app and the worker, so they cannot disagree.
- A task can be Doing and still wait for something: it stays in Doing and shows its "Waits for" badge (advisory, never a lock).
- Moving between lanes (drag, or the card's menu / keyboard):
  - to **Doing**: sets `doing_at` (warns, does not refuse, if it is waiting);
  - Doing to **Ready**: clears `doing_at`;
  - to **Done**: marks done (the existing tick-off, with the existing warning if it waits); `doing_at` is cleared;
  - to **Waiting**: not a place you drag to, because it is derived. The lane shows a hint: "Waiting is worked out from 'waits for' links."
  - Reopening a done task puts it in Ready or Waiting (derived), not Doing.
- Order inside a lane: by `rank` (fractional, set by dragging or Move up/down), and tasks with no rank come after, ordered by due date, then by dependency depth, then by creation time. A prerequisite never sorts below a task that waits for it within the same lane where no rank says otherwise.

### 2.3 Rows (structure by project)

- Rows are projects, with a "No project" row last. A row heading shows the project colour, name and "x of y done", and can be collapsed.
- "Group by project" can be switched off (one row). The project filter and the person filter (Everyone, Mine, each person) sit in a quiet toolbar and are kept in the URL.
- Notes are not on the Lanes board (they have no stage). A "Notes" button opens a drawer listing notes, with their linked tasks; the Map is where notes live visually. Notes linked to a visible task show as a small note chip on that task's card.

### 2.4 The card

Same family as the redesigned task card, plus:
- a stage-appropriate left marker (not colour alone: icon and word in the lane heading);
- `Waits for “Title”` (or `Waits for 2 tasks`) with the hourglass, dashed border and muted title when waiting;
- `Needed for N` (an arrow icon) when others wait for it;
- the assignee avatar, the due chip, the project chip (when rows are off), the Claude star.
- A card menu (the ⋯ button, also opened with the keyboard): Start / Back to Ready / Done / Reopen, Move up, Move down, Open, Show in Map.

### 2.5 Chains: making dependencies visible without spaghetti

- Always on: the badges above and the lane position. No arrows by default.
- **Select a task** (click, tap or keyboard): its whole chain lights up. Upstream tasks (what it waits for, all the way back) and downstream tasks (what waits for it, all the way forward) get a 2 px accent outline and a small order number; every other card dims to 40 %. Arrows are drawn only for that chain (an SVG overlay over the lanes, solid with a head, from the earlier task to the later one). Press Escape or click the background to clear.
- A **Chain panel** in the item panel's Linked section keeps the existing groups (Waits for, Needed for, Related) and adds **Previous** and **Next** buttons that move the selection along the chain.
- **Keyboard:** arrow keys move between cards (up and down inside a lane, left and right across lanes), Enter opens the item, `[` selects the first open prerequisite, `]` the first task that waits for it, `D` starts it (Doing), `X` ticks it off, `/` or Ctrl/Cmd+K opens Jump. Shortcuts are listed in the existing shortcuts dialog, and ignored while typing in a field or when a dialog is open.
- The **Ready now** count is shown on the Ready lane heading and in the page title area ("5 ready now").

### 2.6 Sequence view

- A layered diagram per project (project chosen in the toolbar; "All" lists each project's diagram one after another): column = step (longest path from a task with no prerequisite), so work reads left to right. Tasks with no dependencies are listed in a compact "Independent" group above.
- Arrows only between adjacent or nearby steps, drawn with orthogonal routing and a small gap; long linear chains of 4 or more can be collapsed to one "chain of N" node, expandable.
- Done tasks are muted. The selected task highlights its chain here too.
- Implemented with our own small layering function (no new dependency, 80 tasks at most), as pure tested code.
- On a phone the Sequence view is the main form: a vertical list of steps ("Step 1", "Step 2", …) per project, each task a card with its "waits for" text, tap to open. The left-to-right diagram is for wider screens.

### 2.7 Moving around

- **Jump** (`/`, Ctrl/Cmd+K, and a button): search tasks and notes by title, with the last five visited items shown first as "Recent". Choosing a task scrolls its lane into view, selects it and opens its panel; choosing a note opens it and offers "Show in Map".
- Fit and zoom controls stay on the Map. The Map also gains "Show on map" from any task card.
- Phone: one lane at a time with a sticky lane tab strip (Waiting 3, Ready 5, Doing 2, Done), horizontal swipe between lanes (scroll-snap), the row headings stay. Cards drag to reorder and to move between lanes (section 2.0), and have the menu as the alternative.
- Phone chains: the chain arrows overlay is a desktop feature (one lane at a time leaves no room for it). On a phone, selecting a task shows a **Chain sheet** (a bottom sheet, half height): the steps in order as a vertical list ("1 Book the venue · Done", "2 Send invitations · Doing", "3 …"), the selected one marked, Previous and Next buttons, tap a step to jump to it. Cards of the chain in the visible lane get the accent outline and number; the lane tabs show how many chain members are in each lane ("Ready 2"), so you can swipe to them.

## 3. Data and server changes

New migration (next free number):
- `tasks.doing_at TEXT NULL` (set when started; cleared when done or stopped).
- `tasks.rank REAL NULL` (lane order; null = unranked).
- No change to the `status` CHECK (open or done): Doing is a separate field, so no table rebuild.

Server:
- The single mutate path: both fields are task fields recorded in events (revert restores them). Setting `doing_at` or `rank` records one event; a drag-reorder records one event.
- `PATCH` task accepts `doing` (boolean, server sets `doing_at`) and `rank` (number). Done clears `doing_at`. Reopen leaves it null.
- Rank helper: `rankBetween(before, after)` pure, with periodic renormalisation if gaps get below 1e-6.
- **MCP stays exactly 13 tools.** `get_board` gains a read-only `stage` ("waiting" | "ready" | "doing" | "done") on each task. Claude cannot set `doing` or `rank` (a person's working state, and SPEC section 5 limits). `create_task` is unchanged (tray, no stage change).
- Provenance, notifications and logging rules apply as for every other task change (push announcer for "started" is not added; only new items announce).

SPEC sections 1, 3, 4.1 and 5 stay as written. Sections 4 (task fields), 7 (get_board output), 8 (the board) and 13 are updated to say this.

## 4. What stays (tests and hooks)

The Map keeps every current behaviour and e2e hook (`.react-flow__*`, the dependency edge hooks, `.tray-item`, `.task-waiting`, the Link actions toolbar, the shortcuts N and T). Tests that exercise the canvas open `/board?view=map` (changed on purpose, never loosened). The Lanes board must keep: the accessible name `Tick off “t”` and `Reopen “t”` on the checkbox, `.task-waiting` text `Waiting for "<title>"` (kept when exactly one prerequisite; the lane card may say `Waits for` in the badge but must also keep `.task-waiting` with the existing text so existing assertions hold), and the project filter in the URL.

## 5. Build plan (each phase its own branch and agent, merged and checked before the next)

1. **Data and server** (running; unaffected by the phone-first decision) (migration, mutate fields, PATCH, `taskStage`, `rankBetween`, `get_board.stage`, tests, SPEC and architecture docs).
2. **Lanes view, phone first** (view switcher and URL, move the canvas under `view=map`, the shared pointer-drag code with hold-to-pick-up, auto-scroll and lane-tab drops, lanes and rows, card, menu, phone lane strip first and then the desktop layout, tests with touch emulation, tests moved on purpose, styles in the design tokens).
3. **Chains and navigation** (chain highlight and the desktop overlay, the phone Chain sheet, Previous/Next, keyboard, Jump and Recents, Ready-now counts, shortcuts dialog).
4. **Sequence view** (layering function, diagram, collapse, phone list, tests).
5. **Polish and docs** (screenshots light and dark at 1440 and 390 px, accessibility pass, a What's new entry "A clearer board", DECISIONS, SETUP/architecture, the handover queue).

## 6. Open risks

- Touch drag has to coexist with scrolling and with iOS and Android gestures (long-press text selection, pull to refresh, edge swipes). Mitigations: the 250 ms hold, `touch-action` set on the dragging card only after pick-up, the edge-swipe zone not used as a drop target on iOS, and the menu as a full alternative. Test on a real phone before relying on it; the emulated test proves the logic, not the feel.
- Rank collisions from two people reordering at once: last write wins, then a renormalise; accepted.
- The research found no measured threshold for when arrows become unreadable; the chain-only arrows and the Sequence view avoid depending on one.
- The "chain mode" dimming, previous/next along a chain and numbering are our own design: watch how they are used and change them after the owner has tried them.
