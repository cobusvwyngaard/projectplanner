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

### 7. Projects, with tasks linked to them

Requested 2026-12-14. The owner wants to create projects and link specific
tasks to specific projects.

**Owner decision (2026-12-14):** a project is a label-like grouping, not a
separate board. A task belongs to at most one project. Notes are not part of
this (tasks only, as asked).

Details (proposed):
- A project has a name, a colour, an optional short description, an optional
  due date and can be archived. People create and edit projects in a new
  **Projects** page (top navigation). Claude cannot create, rename or archive
  projects (as with labels); it can read them and set a task's project.
- A task has an optional project, chosen in the task panel, on the card
  (a small coloured chip with the project name) and when a task is created.
  Removing a project from a task, or archiving the project, never deletes
  tasks.
- The Projects page lists each project with its open and done task counts,
  the next due date and its tasks; selecting a task opens the usual panel.
- The board and the List view can filter by project ("All projects", one
  project, "No project"); the List view can also group by project.
- Every write goes through mutate, with events, history and revert like
  everything else (a new entity `project`; `tasks.project_id`).
- Claude: `get_overview` returns the projects, `get_board` returns each
  task's project and can filter by it, `create_task` and `update_task` take a
  `project_id`. The tool list stays at 13 tools.
- Asked about but left out for now: projects on notes, several projects per
  task, a separate board per project (close to Phase 6, SPEC section 12).

### 8. Feedback button: text or voice, stored for Claude Code

Requested 2026-12-14. A feedback button where people record feedback on the
app as a voice recording or as text, stored so that a Claude Code session can
pick it up and work it in.

**Owner decision (2026-12-14):** feedback is exported as a file, not read
through a new Claude connector tool (SPEC section 5 stays as it is).

Details (proposed):
- A **Feedback** button in the top bar (and in the menu on a phone) opens a
  sheet like the capture sheet: type text, or record or upload a voice note.
  Voice is stored in R2 and transcribed through the existing ElevenLabs path
  with the same retries; text is kept as typed. The sheet quietly adds the
  page the person was on (the route and view, not item contents) and the
  author and time.
- Feedback is separate from captures: it never appears in the Inbox and
  Claude's planner run never sees it. Its own table `feedback` (author,
  kind text or voice, text, audio key, transcript status, page, status
  `new` / `in_repo` / `done`, created and handled times).
- Settings gets a **Feedback** section: the list, each item's text or
  transcript and audio, and a button **Download feedback.md** that exports
  every `new` item in the fixed format below and marks those items `in_repo`
  once the person confirms the file was saved. A person can also mark an item
  done again with a note.
- Export format (one section per item, so a Claude Code session can read it
  and tick items off): `## FB-<id> · <date> · <author initials> · <page>`,
  a line `Status: new`, then the text or transcript, then `Audio: yes/no`.
- The owner saves the file into the repository as
  `docs/feedback/inbox-<date>.md`; the project manager reads it, turns each
  item into a finding in this file (or answers it), and records the item ids
  it handled. This procedure goes into docs/project-manager.md.
- Privacy: logs hold ids, counts and result words only, never feedback text,
  transcripts or file names.

### 9. Push notifications that show where new items appear

Requested 2026-12-14. Every person who wants it gets a push notification
when something new appears, saying what and where.

**Owner decision (2026-12-14):** everyone who has switched notifications on
receives them, except the person who made the change. Off by default and
switched on per device in Settings.

Details (proposed):
- Triggers: a new task, note, project or capture (voice, text, upload or
  email) made by another person, by Claude, or arriving by email. Not edits,
  moves or ticking tasks off. One mutation batch gives one notification: a
  Claude run that adds twelve items says "Claude added 12 items", not twelve
  alerts (the notification `tag` replaces an unread one from the same source).
- Text: "Person 2 added a task: Book plumber" (title shortened to about 80
  characters; email captures say "New email in the Inbox", with no subject or
  sender). Tapping it opens the planner at that item, or at the Inbox for a
  capture ("where new items appear").
- Settings → Notifications: a switch per device (browser permission asked
  only when the person switches it on), a "Send a test" button, and the list
  of this person's devices with a way to remove one. A device that the push
  service reports gone (404 or 410) is removed automatically.
- iPhone and iPad only deliver web push to the planner installed on the home
  screen (iOS 16.4 or later); say so in Settings.
- How: the standard Web Push protocol with VAPID, written with the Workers'
  built-in WebCrypto (no new npm dependency). Two new things the owner
  provides in Cloudflare, never in the code: `VAPID_PRIVATE_KEY` (secret) and
  `VAPID_PUBLIC_KEY` (variable); SETUP.md gets a step that says how to make
  the pair. The service worker (static/sw.js) gets `push` and
  `notificationclick` handlers.
- Delivery goes through each browser maker's own push service (Google,
  Mozilla, Apple). That is free and unavoidable for web push, but it is an
  outside service: **the owner must accept this once** (the rule "no new
  external services" is otherwise firm).
  **Owner decision (2026-12-14): accepted.** The browser makers' push
  services may be used for web push, and nothing else outside the Worker. Payloads are encrypted for the
  device; logs never hold endpoints, keys or titles.
- Free plan: at most a handful of devices, sent from the same request after
  the mutation commits (a failed push never fails the write); a cap on
  devices per person (for example 5) keeps the subrequest count safe.

### 10. A calmer, more pleasing look (Claude Design)

Requested 2026-12-14. The owner wants Claude Design to redesign the planner
into something more pleasing. The brief for it is `docs/design-brief.md`. The
redesign is a separate step from the features above: build the features
first, then hand the brief and screenshots to Claude Design, then bring its
result back as ordinary coding prompts.

## Done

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
