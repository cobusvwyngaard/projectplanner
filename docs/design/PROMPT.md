# Prompt for Claude Code: apply the redesign

Copy everything below the line into Claude Code, opened in this repo.

---

Restyle the Shared Planner to the new design in `docs/design/`. This is a visual and layout pass across the whole app in one go. Keep every behaviour, route, API call and data shape as it is, unless a step below says otherwise.

## What's in docs/design

- `screens/*.png`: the target, one picture per screen in light and dark. Desktop pictures are 1440 px wide; phone pictures are 390 px wide at 2× scale. **Look at the matching pair before you change each screen.**
- `reference-html/*.html`: the same screens as static HTML and CSS (light). Read these for exact sizes, spacing and structure. They are references, not app code: don't import them.
- `tokens.css`: the new design tokens. It ends with a block that maps the old variable names (`--text`, `--muted`, `--claude-bg`, …) onto the new ones, so existing CSS keeps working while you go.
- `reference-components.css`: the canvas's component styles (buttons, chips, inputs, switch, cards, stickies, tabs, sheets, table). Copy values from it into the app's own classes; don't add it as a stylesheet.
- `icons.tsx`: a drop-in replacement for `src/app/components/icons.tsx`. It keeps every export name and adds new icons, `ClaudeIcon` (filled star) and `LogoMark`.
- `notes.md`: what changed on each screen and why, plus the decisions that must not change.

Also read `docs/design-brief.md`. Its "Keep" and "Hard limits" sections still apply.

## Ground rules

- React and plain CSS only. No new dependencies, no web fonts, no CDNs, no external icon sets, no images that need a server.
- Keep the existing class names where you can and restyle them, rather than renaming everything. `styles.css` and `board/board.css` stay the two sheets.
- Accessibility: text contrast at least 4.5:1 (3:1 for large text and for meaningful icons), a visible focus ring (`2px solid var(--focus)`, offset 2px), touch targets of at least 44 × 44 px on phones, and everything usable by keyboard. Colour is never the only signal.
- Light and dark both work, following the device. Respect `prefers-reduced-motion`.
- All copy in South African English, with dates like 14 Dec 2026.
- When an accessible name or visible label changes (for example Record → Capture), update the unit and e2e tests that use it, on purpose. Don't weaken a test to make it pass.

## 1. Tokens and icons

1. Replace the two `:root` blocks at the top of `src/app/styles.css` (light, and dark inside `prefers-color-scheme`) with the contents of `docs/design/tokens.css`. Keep the focus and reduced-motion rules it contains.
2. Replace `src/app/components/icons.tsx` with `docs/design/icons.tsx`.
3. Base type: body 15px/22px `var(--font-sans)`, and 16px for inputs on phones. Page and panel titles use `var(--font-display)`, 22px/28px, weight 700.
4. Optional: if it's cheap, add a Theme setting (Same as device / Light / Dark) that sets `data-theme` on `<html>`, kept per device in `localStorage`. Skip it if it isn't cheap.

## 2. App shell (`App.tsx`, `styles.css`)

- **Desktop** (wider than the existing `useIsPhone` breakpoint): replace the top header with a left sidebar, 236 px wide (see `desktop-board-*.png`). From the top:
  - the logo (`LogoMark`), "Shared Planner" and "Cobus & Janice"
  - a full-width primary **Capture** button (mic icon, `C` shortcut hint) that opens the capture sheet
  - nav links with icons, with the current page in `--accent-soft` / `--accent-ink` and the Inbox count as a pink pill
  - a spacer, then a quiet "Send feedback" button
  - the signed-in person at the bottom
- Each view gets a slim top bar: page title, view-specific controls, then search and the bell on the right.
- **Phone**: the tab bar is Board, List, a centre **+** button (52 px, `--accent-fill`, radius 18) that opens the capture sheet, Inbox and Activity. Remove the floating pink Record button, which covers content. Projects, Settings and Feedback move to a menu on the avatar in each page's header (`[title] … bell, avatar`). Pad the tab bar for the home indicator with `env(safe-area-inset-bottom)`.
- The "Updated <date>" build stamp can go to the bottom of Settings.

## 3. Shared components

Restyle the existing classes to match `reference-components.css` and `system-components-*.png`:

- `.button` (secondary), `.button--primary`, `.button--quiet`, `.button--danger`, `.button--small`
- `.icon-button` (36 px on desktop, 44 px on phone)
- `.input`, `.select`, `.textarea`, `.field-label`, `.field-error`
- `.switch`, `.segmented` / `.segment`, `.list-tabs` / `.list-tab`, `.chip`, `.badge`, `.count`, `.notice`, `.banner`, `.toast`, `.modal`, `.empty`

Buttons are 36 px high with a 10 px radius (44 px and 12 px on phones), and weight 600.

**Attribution, the biggest visible fix.** On board cards and list rows, stop rendering `ProvenanceLine` ("Claude (via Cobus) · changed by Cobus").

- Show only the assignee's avatar (22 px circle, initials, the person's colour).
- When `prov.created_by.kind === "claude"`, add a small purple `ClaudeIcon` (14 px, `color: var(--claude)`, `aria-label="Created by Claude"`).
- Claude is never shown as a letter. Anywhere an actor avatar appears, Claude is a purple circle with the white star. This fixes "C" meaning both Cobus and Claude.
- The full "created by / changed by" stays, in the item panel's History, and in Activity, as a quiet line: avatar, name, then the time in `--ink-3`.

## 4. Board (`board/BoardView.tsx`, `board/cards.tsx`, `board/board.css`, `board/LinkEdge.tsx`, `board/Tray.tsx`)

- **Background**: `--canvas` with 1 px dots in `--canvas-dot` every 22 px.
- **Toolbar**: one floating bar, top-left (radius 14, `--shadow-md`): Note, Task, a divider, Tray (with count), then the label filter. On phones it is one row of 44 px buttons. It replaces the current two rows of big buttons.
- **Zoom**: a floating group bottom-left on desktop (−, percentage, +, fit, keyboard shortcuts) and a vertical stack bottom-right on phones. Hide the React Flow attribution (`proOptions={{ hideAttribution: true }}`).
- **Handles and remove**: show the React Flow handles and the card × only when the card is hovered, focused or selected. Today they show on every card.
- **Task card**: white `--surface`, 1 px `--border`, radius 12, `--shadow-sm`, padding 12/12/10. Contents:
  - a round 20 px checkbox (done = `--success` fill with a white tick) and the title (14/20, weight 600, struck through and `--ink-3` when done)
  - a meta row indented 30 px: due (calendar icon and date), or "Waits on N" (hourglass icon), or overdue (`--danger-ink`, alert icon and "Overdue · 11 Dec"), then a spacer, the Claude star if applicable, and the assignee avatar
  - a project chip if it has a project; drop the left colour border
- **Note card**: background is the label colour (`--note-default` = `--label-paper` when there's no label, no longer yellow). Radius `4px 4px 14px 4px`, padding 12/14/10. The footer has the label name on the left and the creator's avatar on the right; Claude-made notes get a purple 1.5 px ring and a small "Claude" chip.
  - **Dark mode**: labels store one light hex. Fill notes with `color-mix(in srgb, <label hex> 38%, #1a1418)` and `var(--ink)` text, then check contrast.
  - **Attention**: if notes have a needs-attention state, show it as a yellow pill tab across the top-left edge (`--attention` with `--on-attention` text, attention icon, "Needs attention"). If there is no such state, don't add one in this pass.
- **Selected card**: a 2 px `--accent` outline, offset 2 px.
- **Lines**: a dependency is a solid 1.75 px `--ink-3` line with an arrowhead, from the task that comes first to the task that waits. A plain link is a dotted 1.5 px `--border-input` line (dash `1 5`, round caps) with no head. A selected line is `--accent`, 2.25 px. Add a small legend bottom-right: "→ waits on", "··· linked".
- **Project regions** (soft dashed areas behind a project's cards) are drawn on the canvas but don't exist in the data yet. Leave them out of this pass.

## 5. Item panel (`panel/ItemPanel.tsx`, `panel/fields.tsx`, `panel/LinksSection.tsx`)

- **Desktop**: a 384 px panel on the right, full height, with a border on the left. On phones it's a bottom sheet (radius 24 at the top, a grab bar, the board dimmed behind with `--overlay`). See `desktop-board-*.png`, `desktop-note-panel-*.png` and `phone-task-sheet-*.png`.
- **Header**: the eyebrow "Task" or "Note" with its icon, then More and Close icon buttons. The title is 22/28 display.
  - Tasks: a "Mark done" button (the primary action on phones).
  - Notes: the header area is filled with the note's label colour, so the panel reads as the sticky.
- **Fields**: a two-column grid on desktop (label column 96 px: Who, Due, Project, Labels, Waits on). Empty values read as quiet actions ("Add a date", "Link a task"). On phones these are 52 px rows with a chevron.
- **History**: avatar, a sentence in plain words, and the time, with Claude in purple. The footer has Delete (danger, quiet) and the save state ("Saved", or "Saving…").

## 6. List (`list/ListView.tsx`)

- Keep the existing tabs (Mine, Janice's, Overdue, This week, …) but make them a single underlined tab row that fits on one line on desktop. On phones the row scrolls sideways, with a fade on the right edge.
- The label filter and grouping become quiet buttons at the end of the tab row.
- Quick add is one bordered field with a + icon and an "Enter" hint (on phones, a 44 px + button).
- **Desktop**: grouped by project. Each group has a heading with the project's colour square, its name and "x of y done", then a plain `<table>` with columns Task, Due, Who, Waits on, Label and Changed (Changed = the last changer's avatar plus "2 h").
- **Phone**: rows at least 56 px, with the checkbox hit area 44 px and a second line for due, waits-on or label.
- Overdue is always red text, the alert icon and the word "Overdue".

## 7. Inbox (`inbox/InboxView.tsx`, `capture/AudioPlayer.tsx`)

- Keep the existing statuses and filters (New, Claimed, Processed, Ignored, All), styled as the tab row. The counts sit in pills.
- Each capture is a card (radius 14, padding 20). The header has a 40 px rounded tile with the source icon (mic, mail, photo or type), the kind as a title, and who and when.
- **Voice notes**: a player row on `--surface-2` with a round 44 px play button in `--accent-fill`, a static waveform or progress bar, and the duration. The transcript sits under it in `--ink-2`.
- **What Claude did** (from the run that processed it): a box in `--claude-soft` headed by the star and "Claude made 1 task and 1 note", with one row per item that links straight to it.
- **Actions**: keep Ignore and Mark as processed. If the capture has a processing run, add "Undo what Claude did", which calls the existing revert-run action.
- If Claude left a question on the capture, the box turns `--attention-soft` / `--attention-ink` with the attention icon. Only do this if the data already carries such a question.
- Loading: skeleton lines, not a spinner.

## 8. Activity (`activity/ActivityView.tsx`, `components/events.tsx`, `lib/activity.ts`)

- **Never show raw coordinates.** Drop the "Position: 305, 28 → 268, −2" diff. A position-only change reads "moved a card on the board", and consecutive position-only events by the same actor within a few minutes collapse into one entry: "Cobus moved 3 cards on the board", listing the first two titles and "and 1 more". Revert on a collapsed entry reverts all of them, or is hidden if that isn't supported.
- **Renames**: the old title struck through in `--ink-3`, an arrow, then the new title.
- **Claude entries**: "Claude filed Cobus's voice note", with what it made as outline chips.
- **Filters**: one row. A segmented control (Everyone, Cobus, Janice, Claude), replacing "All / Humans only / Claude only" plus the Person select, and a "Last 7 days" date button that opens the existing From/To range.
- **Layout**: entries grouped under day headings ("Today", "Sunday 13 Dec") in cards. Revert is a quiet button that appears on row hover or focus on desktop, and is always visible on phones.
- Keep the "Changes / Claude runs" tabs.

## 9. Projects (`projects/ProjectsView.tsx`)

- A card grid (`repeat(auto-fill, minmax(300px, 1fr))`, gap 16).
- Each card has:
  - a 56 px progress ring in the project colour, with "3/5" inside
  - the name with its colour square, and a one-line description
  - "Next up" (the first open task, with its due date, or a dashed "Add the first task")
  - the last update (avatar and time), and a "Show on board" link
- The grid ends with a dashed "New project" card.

## 10. Settings (`settings/*`)

- Each section is a card with two columns: title and one-line description on the left (max 240 px), controls on the right.
- Switch rows have a label and a help line, with the switch on the right. Notifications shows a status chip ("On for this laptop") and "Send a test".
- Labels: one row per label (swatch, name, item count, edit). Add the help line "Yellow and purple are not offered: yellow means 'needs attention' and purple means Claude." Remove yellow and purple from the label colour presets; keep custom colours.
- Profile: say that Claude always shows as the star.
- Delete-type actions use the danger style.

## 11. Capture and feedback sheets (`capture/CaptureSheet.tsx`, `capture/FeedbackSheet.tsx`)

- **Capture**: on phones, a bottom sheet; on desktop, the same content in a centred modal 440 px wide.
  - A big round record button (112 px, `--accent-fill`, with a 10 px `--accent-soft` halo), "Tap to record" and one line of explanation.
  - Three 76 px tiles: Type, Photo, File.
  - A row "Feedback about the app" that opens the feedback sheet.
  - Recording keeps its existing behaviour and auto-start. Phone + then Record is two taps from anywhere.
- **Feedback**: a back arrow to Capture, a segmented kind control (Problem, Idea, Other), the textarea, the screenshot switch with a thumbnail, and one help line. "Send feedback" is the primary full-width button. Keep the existing fields and behaviour; restyle only.

## 12. Notification prompt (new; small)

The first time someone else adds something for this person and `Notification.permission === "default"`, show an in-app sheet before the browser's own prompt (see `phone-notification-prompt-*.png`):

- the bell with two avatars, and the title "Know when Janice adds something for you" (use the other member's name)
- an example notification card, and three ✓ / ✗ lines
- "Turn on notifications" (primary) and "Not now" (secondary, the same size)

"Turn on" runs the existing subscribe flow from `NotificationsSection.tsx`. "Not now" stores a flag, and the app doesn't ask again: Settings stays the way back.

## 13. Sign-in (`src/worker/auth/login-page.ts`, `src/worker/auth/html.ts`)

The page is rendered by the worker with its own small stylesheet. Keep the phrase-only flow and the exact messages.

- Copy the needed tokens into that stylesheet (light and dark, system fonts).
- Centre one card on `--bg` with the dot pattern: `LogoMark` (inline SVG), the "Shared Planner" title, "Welcome back.", the "Enter your phrase" field with the Show button beside it, and a primary full-width "Sign in".
- The error is a `--danger-soft` banner with the alert icon above the field, and the field gets `aria-invalid`.
- Footer: a lock icon and "A private planner. Only its members can sign in."

## 14. Empty, loading and error states

Use `system-states-*.png`:

- **Inbox empty**: "All caught up", with a Record button.
- **Overdue empty**: "Nothing overdue. Every open task is on time."
- **Empty board**: "A blank board", with Note and Task buttons and the `C` hint.
- **Loading**: skeleton rows, with no spinner for the first second.
- **Offline**: a `--warning-soft` banner with the wifi-off icon. This replaces today's `.sync-banner` copy: "You're offline. Changes are saved here and sync when you're back." Keep the existing behaviour.
- **Failed save**: a `--danger-soft` banner with Try again.
- **Failed transcription**: a red line on the capture card, with Listen, Type it instead and Delete.

## 15. Check your work

1. Run `npm run check`, then `npm run test:e2e`. Fix what breaks.
2. With Playwright, screenshot every route at 1440 × 900 and at 390 × 844, in light and dark (`colorScheme`). Compare each one with `docs/design/screens/<name>-<theme>.png` and fix clear differences in layout, spacing, colour and type. Keep the pictures out of git.
3. Keyboard pass: Tab through the shell, board toolbar, item panel, capture sheet and settings. Every control is reachable and has a visible focus ring.
4. Contrast: spot-check text on stickies (both themes), chips and banners against 4.5:1.
5. Add a short entry to `DECISIONS.md` (redesign applied, tokens in `styles.css`, Claude shown as a star, yellow reserved for attention), and update `docs/agent-log.md` as usual.

When you're done, list anything from `docs/design` that you skipped or changed, and why.
