# Findings from live testing

Problems and requests found while the owner uses the live planner. Each item
is fixed later through a coding prompt; when it is done, it moves to "Done"
with the commit that fixed it.

## Open

### 5. Usage records Claude Code can analyse for future development

Reported 2026-10-23 (future development, not urgent). The owner wants a
record of how the planner is used that the project manager (a Claude Code
session) can read and analyse, so suggestions for future development rest on
real use rather than guesses.

What exists today:
- The `events` table already records every change, sign-in and sign-out,
  with who (person, or Claude for a person), when, which kind of item and
  which action. It does not record reading: opening a view, searching or
  scrolling leave no trace.
- The Worker's own logs (Cloudflare Workers Logs, `observability` on in
  `wrangler.jsonc`) hold a few lines per request type and errors, kept for
  a few days, visible only in the owner's Cloudflare dashboard.
- A Claude Code session cannot read either: it has no planner session or
  Cloudflare access, and must not be given secrets.

Proposed (to be settled with the owner before any prompt):
- **A usage summary, not raw logs.** A Worker route that returns counts
  only: per day and per person (by user id, or "Claude for <id>"), events
  by action and item kind, captures by kind, Claude runs started and
  finished, warnings and refusals, and (if the owner agrees, see below)
  views opened. Never titles, text, addresses, subjects, file names or
  phrases, in line with the privacy rule for logs.
- **Views opened (optional).** Counting which views are opened (board,
  list, inbox, activity, settings, item panel) needs a small new record:
  one row per person per view per day, increased on each opening, so it
  costs one D1 write per opening and stays far inside the free plan. This
  is first-party counting in the planner's own database, not an analytics
  service.
- **How Claude Code reads it.** Options, each needing an owner decision:
  (a) the owner downloads the summary from Settings as a JSON file and
  gives it to the project manager (simplest; nothing new can reach the
  data); (b) a scheduled job writes the summary into the repository
  (needs a token with push access stored in Cloudflare, which the owner
  sets); (c) a read-only usage tool on the planner connector (changes the
  fixed list of 13 tools, so it needs the owner's explicit approval).
  The project manager recommends (a) first.

Owner decisions needed: whether to count views opened; which way the
summary reaches Claude Code; how many days of history the summary covers.

### 6. Sign-in on iPhone Safari refused with the right phrase

Reported 2026-10-24: several sign-ins on iPhone Safari on 23 Oct failed
although the owner checked that the phrase was typed correctly.

Every refusal shows the same message ("That didn't work…", SPEC 3.3), and the
Worker logs nothing about why, so the cause cannot be read from the code or
the logs alone. Possible causes, most likely first:
1. **The phrases are no longer set.** If `LOGIN_PHRASE_1/2` were last set in
   the dashboard as plain text rather than as secrets, a `wrangler deploy`
   replaces them with the variables in `wrangler.jsonc` (there are none), so
   both become blank and every phrase is refused, on every device, with no
   log line. Three deploys ran between 00:44 and 01:02 on 23 Oct (SA time).
   Secrets are not affected. Check: Worker → Settings → Variables and
   Secrets lists both, with type Secret.
2. **A lockout.** After 5 wrong attempts from one address, every attempt is
   refused for 15 minutes, then 30, 60 … minutes after each further 5, even
   with the right phrase, with the same message; the count resets 24 hours
   after the last failure or lockout. Once (1) or (3) caused a few failures,
   further correct attempts keep failing.
3. **The iPhone keyboard changed the phrase.** Since 23 Oct the phrase can be
   shown, and a shown field is a text field, where iOS autocorrect and Smart
   Punctuation apply: a straight apostrophe becomes ’, "--" becomes "—", and
   two spaces become ". ". The planner compares after trimming, collapsing
   spaces and lower-casing only, so those count as a different phrase. Saved
   passwords (Keychain) may also fill an old phrase after the reset.
4. Less likely: the sign-in worked but Safari did not keep the cookie; then
   the phrase page comes back **without** the red message.

Proposed changes (owner to decide):
- `autocorrect="off"` on the phrase field, so showing the phrase does not
  switch on autocorrect.
- One privacy-safe log line per sign-in attempt with its result word only
  (`ok`, `no match`, `locked`), and a line when a phrase secret is not set;
  never the phrase, the address or the user agent.
- Not proposed: treating ’ as ' or "—" as "--" when comparing, which would
  change SPEC 3.1's normalisation (fixed); phrases of plain words avoid it.

### 10. A calmer, more pleasing look (Claude Design)

Requested 2026-12-14. The owner wants Claude Design to redesign the planner
into something more pleasing. The brief for it is `docs/design-brief.md`. The
redesign is a separate step from the features above: build the features
first, then hand the brief and screenshots to Claude Design, then bring its
result back as ordinary coding prompts.

### 11. A "What's new" window about developments in the app

Requested 2026-12-14. When a person opens the planner after the app has
gained new things, a "What's new" window tells them about the developments
in plain words, so they get a sense of how the app is growing. (The first
reading of this request, about changes to the planner's contents, was wrong:
that is what Activity already does.)

Details (proposed):
- **Where the text lives:** one file in the repository, `src/shared/whats-new.ts`,
  a list of entries, newest first. Each entry has an id (its date, e.g.
  `2026-12-14`, with `-2` for a second one that day), a date, a short title
  and two to six one-line points written for the people who use the planner,
  not for developers (no file names, no jargon). The project manager and the
  coding agents add an entry for every user-visible change they merge; this
  becomes a standing rule (docs/project-manager.md sections 1 and 3).
- **When it opens:** when the planner is opened and the newest entry is one
  signed-in person has not seen. It shows every unseen entry, newest first
  (at most the latest 3, with the full history in Settings). For a person who
  has never seen it, it shows the latest entry once, so people who already
  use the planner see what this release brought. Never while the sign-in
  page, the capture sheet, the feedback sheet or an item panel is open (it
  waits until they are closed).
- **Remembering (owner decision, 2026-12-14: per person):** the id of the
  newest entry each person has seen is kept on the server, in a small table
  (`whats_new_seen`: user id, entry id, when), not on the device. A person
  who has read it on the laptop is not shown it again on the phone, and
  signing in on a new device does not repeat it. "Got it" stores it. It is
  written outside mutate like push devices and feedback (it is a marker, not a
  change to the planner), and never moves backwards.
- **Looking again:** Settings gets a "What's new" section with a button that
  opens the same window on the full history, newest first.
- **Starting content:** entries for 22 Oct 2026 (the pink colour scheme and
  showing the phrase while typing) and 14 Dec 2026 (arrows that show which
  task waits for which; projects; the Feedback button; notifications when
  new items appear; the "Updated" date beside the title), each point one
  plain sentence.
- **Looks:** a bottom sheet on a phone and a centred dialog on a laptop, the
  newest entry first with its date, calm and quick to dismiss. A real dialog:
  focus trap, Escape closes it, focus returns afterwards; South African
  English.

## Done

### 9. Push notifications that show where new items appear

Done 2026-12-14 in 0beece8 (devices and sender), 6d98634 (when and what to send), f795ea1 (service worker and settings) and the docs commit that follows. Everyone who has switched notifications on gets a push when someone else, or Claude, adds a task, note or project, or when a voice note, text, file or email arrives in the Inbox; the person who made the change is not told, and edits, moves, ticking off and archiving send nothing. One batch gives one notification ("Person 2 added a task: Book plumber", "Claude added 12 items", "New voice note in the Inbox"); a tap opens the item, or the Inbox. It is off by default and switched on per device in Settings > Notifications, which also has **Send a test**, this person's devices with **Remove**, and the iPhone and iPad Home Screen note. Web Push with VAPID is written with the Workers' WebCrypto, with no new dependency; the owner makes the key pair once (SETUP.md step 11) and delivery goes through the browser makers' push services, which the owner accepted on 2026-12-14. Without the keys push is silently off and Settings says so. Details are in docs/architecture.md and DECISIONS.md.

### 8. Feedback button: text or voice, stored for Claude Code

Done 2026-12-14 in 9355102 (schema and storage), 593c565 (API and export), 18c2a3a (button, list and export) and the docs commit that follows. A **Feedback** button in the top bar (a menu entry on a phone) opens a sheet to type, record or upload feedback; the page it was left on (a route, never an item) is kept with it. Feedback has its own table and R2 prefix, is transcribed by the same ElevenLabs path with the same retries, and never reaches the Inbox, the change feed's capture rows, Claude's runs or any MCP tool (still 13). Settings has a **Feedback** section: the list with text or transcript, audio, author, time, page and status, **Mark done** (with an optional note) and **Reopen**, and **Download feedback.md**, which exports every 
ew item in the fixed format and, once the person says **I have saved it in the repo**, marks those items in_repo. Activity says someone left or handled feedback, never what it said. The project manager's procedure for reading the saved file (docs/feedback/inbox-<date>.md) still has to go into docs/project-manager.md; that file was not touched. Details are in docs/architecture.md and DECISIONS.md.

### 7. Projects, with tasks linked to them

Done 2026-12-14 in 2fd6e76 (schema and mutate), 4d62aac (API and Claude), a6f3273 (Projects page, task panel, chips, filters) and the docs commit that follows. A project is a label-like grouping (name, colour, optional description and due date, archivable); a task belongs to at most one project; notes are not part of it. Projects are created and edited on the new Projects page, chosen in the task panel and when a task is created, shown as a chip on cards and List rows, and used to filter the Board and the List (kept in the URL) and to group the List. Claude reads projects in `get_overview`, filters `get_board` by them and sets `project_id` on `create_task` and `update_task` (still 13 tools); it cannot create, rename or archive a project. Details are in SPEC 13, docs/architecture.md and DECISIONS.md.

### 2. Links between tasks must show which task depends on which

Done on the Worker and Claude side in `a0fb3e5` and `992c8ba`, and on the app side in `8f19f18`, `243a5f6` and the merge that follows them. Every link carries a direction (`none`, `a_to_b`, `b_to_a`) with ends stored sorted; a task–task dependency draws an arrow from the task that comes first to the task that waits for it, related links stay plain, and the direction is obvious in light and dark. Drawing from one task to another on the board creates a dependency with the source first; the panel groups **Waits for** / **Needed for** / **Related**, offers **This task waits for it**, **It waits for this task** or **Related** when linking to a task, and can reverse or change a link. An open task waiting for an open task shows **Waiting for …** on its card, in the tray and in the List view. Completing a task that still waits for an open prerequisite warns in a toast but does not refuse it. A dependency involving a note or one that would make a circle is refused with a readable message. Link direction events read in words ("made … wait for …" / "made the link … related"), never raw direction values. Worker half merged on 2026-10-23 after review, with fixes: re-linking an unlinked pair and reverting an unlink now follow the two rules, and linking a pair again without a kind no longer turns a dependency into a plain link.

### 4. A pink colour scheme

Done 2026-10-23 in `fb7f4b5`: the palette below is applied to the app,
the board, the sign-in page, the offline page, the manifest and the
theme-color tags; the service worker is `planner-v2` so phones pick it up.

Reported 2026-10-22. The owner wants the planner on a pink base instead of
the current green and beige.

Palette (chosen by the project manager; every text pair checked at 4.5:1 or
better, board lines at 3:1 or better, in light and dark):

| Token | Light | Dark |
|---|---|---|
| --bg | #fbf1f4 | #1a1418 |
| --surface | #ffffff | #241c21 |
| --surface-2 | #fdf6f8 | #1f181c |
| --surface-hover | #f7e6ec | #30262c |
| --text | #241a1f | #f1e8ec |
| --muted | #6b5a62 | #b7a5ad |
| --border | #efd9e1 | #3a2f35 |
| --border-strong | #dcbcc8 | #54454d |
| --field | #fffafc | #1c1519 |
| --accent | #b0306a | #f28cb8 |
| --accent-hover | #962858 | #f7a8ca |
| --accent-text | #ffffff | #2a0a18 |
| --accent-soft | #fbe3ee | #4a2236 |
| --accent-soft-text | #7f1f4b | #f8c4dc |
| --focus | rgba(176, 48, 106, 0.5) | rgba(242, 140, 184, 0.55) |
| --chip-bg | #f3e4ea | #2f262b |
| --chip-text | #4a3a41 | #e0d2d8 |
| board background | #f6e9ee | #140f12 |
| board dots | #e2c6d1 | #3a2d34 |
| board lines | #9c7d89 | #94808a |

Danger/red, amber, warning, the Claude purple and the yellow notes stay as
they are, so warnings and "from outside" marks remain distinct from the pink.
The app icons were regenerated on the pink accent by the project manager.

### 3. The phrase page should let you see the phrase while typing

Done 2026-10-23 in `6fff988`: a "Show phrase" button beside the field
switches it between hidden and visible ("Hide phrase", `aria-pressed`),
keeping the focus and the cursor. Its script is one public same-origin file,
`/login.js`; without JavaScript the button stays hidden and the page works as
before.

Reported 2026-10-22. The sign-in field is a password field, so a typing
mistake in a long phrase cannot be seen.

Wanted: a "Show phrase" control next to the field that switches it between
hidden and visible, hidden by default.

Notes for whoever builds it:
- The sign-in page is deliberately self-contained: a worker test asserts it
  loads no scripts or other files, and the CSP allows scripts only from
  'self'. A show/hide toggle needs a few lines of script, so serve them as one
  small same-origin file (for example /login.js, public like /favicon.svg)
  and adjust that test to allow exactly that file; no inline script.
- The button has an accessible name ("Show phrase" / "Hide phrase") and
  aria-pressed; the field keeps autocomplete="current-password" so password
  managers still fill it. Without JavaScript the page still works (hidden).
- Apply the same control wherever a phrase is typed later (Phase 6 admin).

### 1. Tasks from outside senders must stand out in "Not on the board"

Done 2026-10-21 in `71c075c` and `3edcfca`: the Worker works out
`from_outside` for every task and sends it with the bootstrap, the change
feed, mutation responses and `get_board`; the tray puts flagged tasks below
all others, and the tray item, board card, List view and item panel mark
them in red with the text that says why.

Reported 2026-10-21. An email is accepted when a registered address is in
To/Cc (SPEC 11.2), so an email from anyone else, cc'd to the planner and a
registered person, becomes a capture, and Claude turns it into tasks that
land in the tray ("Not on the board", `src/app/board/Tray.tsx`) like any
other.

Wanted:
- In the tray, tasks that came from an outside sender go **at the bottom**,
  below all other tasks.
- They are **marked in red**.
- They carry the text **"From an unregistered email address"**.

Details:
- "From outside" means: the task's source captures include an email whose
  sender is not a registered planner address. A registered sender whose
  domain failed authentication ("Sender not verified") is flagged the same
  way, with the text "From an email whose sender is not verified".
- The Worker works this out and sends it with each task (`from_outside`
  on TaskView, one of `"unregistered"`, `"unverified"` or null), from the
  task's `source_capture_ids`; the app does not guess.
- The same red marking and text also appear on the task's card on the board,
  in the List view and in the item panel, so the flag does not disappear
  once the task is placed.
