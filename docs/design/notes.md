# Design notes: Shared Planner redesign (Dec 2026)

Source: the design canvas "Shared Planner redesign" in Claude. Pictures are in `screens/`, static references in `reference-html/`.

## Decisions that stay (from docs/design-brief.md)

- Pink accent (`--accent` #b0306a light, #ef7fae dark) on pale pink `--bg` #fbf1f4 / #1a1418.
- Notes are sticky cards filled with their label colour; labels are user-defined and carry no fixed meaning. A note with no label uses Paper, not yellow.
- Purple = Claude, yellow = needs attention, red = danger, amber = warning. None of them is used for labels, and each comes with an icon or a word.
- Claude is shown as a filled purple star, never as a letter, so it can't be confused with a person's initial.
- Attribution stays visible and quiet: assignee avatar on cards; full history in the panel and in Activity.
- Board: free canvas. Dependency = solid arrow from the task that comes first to the task that waits. Link = dotted line, no head.
- System fonts only, inline SVG icons, no external resources. React + plain CSS + React Flow.
- Accessible: contrast 4.5:1 (3:1 large text and icons), visible focus, 44 px touch targets on phone, keyboard throughout.
- South African English, dates like 14 Dec 2026.

## Per screen

### Board (desktop)

Pictures: `screens/desktop-board-light.png`, `screens/desktop-board-dark.png`. Reference: `reference-html/desktop-board.html`.

Board. Before: two rows of big buttons sat on top of the cards, React Flow handles and × showed on every card, and each card repeated “Claude (via Cobus) · changed by Cobus”.
Now: one floating bar (Note, Task, Tray, labels) top-left, zoom bottom-left, a small legend bottom-right. Handles and × only on hover or selection. Cards show the due date or “waits on”, the assignee avatar, and a small purple star if Claude made it. Who changed what moves to the panel’s History.
Projects are soft dashed regions with a name pill. Arrow = waits on; dotted line = linked. Selecting a card opens a 384 px side panel. Notes with no label use Paper, not yellow, so yellow can mean attention.

### List (desktop)

Pictures: `screens/desktop-list-light.png`, `screens/desktop-list-dark.png`. Reference: `reference-html/desktop-list.html`.

List. Same tabs (Mine, Janice’s, Overdue, This week, Done) but they fit on one line; the label filter and grouping become quiet buttons on the tab row. Quick add is one field: type and press Enter.
Grouped by project, one plain table per group, with “x of y done”. Overdue = red text + alert icon + the word. The small “Changed” column shows who touched it last. Selected row uses accent-soft.

### Inbox (desktop)

Pictures: `screens/desktop-inbox-light.png`, `screens/desktop-inbox-dark.png`. Reference: `reference-html/desktop-inbox.html`.

Inbox. Each capture is a card: source icon, who and when, the recording with a waveform, the transcript, then a purple box with what Claude made, linking straight to each item. Two clear actions: Looks right / Undo.
When Claude is unsure, the box turns yellow and offers the actual choices as buttons. “Open” = needs you + in progress, with section headings. Loading uses skeleton lines, not spinners.

### Projects (desktop)

Pictures: `screens/desktop-projects-light.png`, `screens/desktop-projects-dark.png`. Reference: `reference-html/desktop-projects.html`.

Projects (new). One card per project: progress ring with the number inside (colour is never the only signal), colour square, short description, the next task, last update, and “Show on board”, which jumps to its region. A dashed “New project” card ends the grid.
The project colour is the chip on cards and the region name on the board. Five project colours are in the tokens.

### Activity (desktop)

Pictures: `screens/desktop-activity-light.png`, `screens/desktop-activity-dark.png`. Reference: `reference-html/desktop-activity.html`.

Activity. No raw coordinates: consecutive moves by one person become “moved 3 cards on the board”. Renames show old (struck through) → new. Claude entries list what it made as chips.
Filters become one row: Everyone / Cobus / Janice / Claude, plus a date button. Revert is a quiet button that shows on hover or focus (always shown on phone). Grouped by day.

### Settings (desktop)

Pictures: `screens/desktop-settings-light.png`, `screens/desktop-settings-dark.png`. Reference: `reference-html/desktop-settings.html`.

Settings. Two-column sections. Profile: name, initials and colour. Claude never uses a letter, so Cobus’s “C” can’t be mistaken for Claude.
Theme: Same as device / Light / Dark. Notifications in plain words, with a status chip and “Send a test”. Labels: name + colour from a palette without yellow and purple. Claude: auto-file, ask when unsure. Invite stays disabled until more people are supported.

### Item panel: note (desktop)

Pictures: `screens/desktop-note-panel-light.png`, `screens/desktop-note-panel-dark.png`. Reference: `reference-html/desktop-note-panel.html`.

Item panel: note. The header takes the note’s label colour, so the panel reads as the sticky. Attention is a yellow banner plus a switch (icon and words too). Then links and history.
Right: editing, with the focus ring on the text, the label picker open (search, swatches, a tick on the current one, New label) and “Saving…” in the footer. The task panel is on the Board artboard.

### Sign-in

Pictures: `screens/desktop-sign-in-light.png`, `screens/desktop-sign-in-dark.png`. Reference: `reference-html/desktop-sign-in.html`.

Sign-in. Matches the real flow: one phrase field (no username, email or reset), a Show button, Sign in. The page is rendered by the worker (src/worker/auth/login-page.ts + html.ts), so it needs the tokens copied into its own small stylesheet. The phone version shows the error state with the exact existing message.

### Board (phone)

Pictures: `screens/phone-board-light.png`, `screens/phone-board-dark.png`. Reference: `reference-html/phone-board.html`.

Board on phone. One 44 px toolbar row; zoom stack bottom-right; no React Flow watermark. Header: title, filter, bell, and your avatar, which opens Projects and Settings.

### List (phone)

Pictures: `screens/phone-list-light.png`, `screens/phone-list-dark.png`. Reference: `reference-html/phone-list.html`.

List on phone. Rows at least 56 px; the checkbox hit area is 44 px. Tabs scroll sideways with a fade, so the cut-off reads as “more”, not broken.

### Inbox (phone)

Pictures: `screens/phone-inbox-light.png`, `screens/phone-inbox-dark.png`. Reference: `reference-html/phone-inbox.html`.

Inbox on phone. Compact capture cards. Buttons are 44 px, in full-width pairs.

### Activity (phone)

Pictures: `screens/phone-activity-light.png`, `screens/phone-activity-dark.png`. Reference: `reference-html/phone-activity.html`.

Activity on phone. Person filter as pills. Revert is always visible here, because touch has no hover.

### Item sheet: task (phone)

Pictures: `screens/phone-task-sheet-light.png`, `screens/phone-task-sheet-dark.png`. Reference: `reference-html/phone-task-sheet.html`.

Item sheet. Tapping a card opens a sheet, so the board stays in view behind it. Rows are 52 px. Mark done is the primary action.

### Capture sheet (phone)

Pictures: `screens/phone-capture-sheet-light.png`, `screens/phone-capture-sheet-dark.png`. Reference: `reference-html/phone-capture-sheet.html`.

Capture: two taps from anywhere. The + in the tab bar replaces the floating Record button that covered content; then Record. Type, Photo, File and Feedback are on the same sheet.

### Feedback sheet (phone)

Pictures: `screens/phone-feedback-sheet-light.png`, `screens/phone-feedback-sheet-dark.png`. Reference: `reference-html/phone-feedback-sheet.html`.

Feedback: also two taps (+, then Feedback). Kind, text, and an optional screenshot of the screen you came from.

### Notification prompt (phone)

Pictures: `screens/phone-notification-prompt-light.png`, `screens/phone-notification-prompt-dark.png`. Reference: `reference-html/phone-notification-prompt.html`.

Notification prompt. Ask in the app before the browser’s prompt, the first time someone else adds something for you. The example shows who, what and where. “Not now” is as big as “Turn on”. No nagging: after Not now, only Settings asks again.

### Sign-in (phone)

Pictures: `screens/phone-sign-in-light.png`, `screens/phone-sign-in-dark.png`. Reference: `reference-html/phone-sign-in.html`.

Sign-in on phone, showing the error state: the existing message in a red banner with an icon, and the field marked invalid.

### Design system

Pictures: `screens/system-tokens-light.png`, `screens/system-components-light.png` / `-dark.png`, `screens/system-states-light.png` / `-dark.png`. Tokens as code: `tokens.css`.
