# Architecture

How the shared planner is put together. SPEC.md says *what* to build; this
file says *where* things live and the conventions every module follows.

## Runtime layout

One Cloudflare Worker (`src/worker/index.ts`) serves everything:

```
request ─► plain http on a host other than localhost: 308 to the same URL on https
        ─► POST /register listing a redirect URI other than Claude's or a
          loopback one: 400 invalid_redirect_uri (oauth/redirects.ts)
        ─► providerFor(origin): OAuthProvider (@cloudflare/workers-oauth-provider), one per origin
            ├─ /mcp                      bearer token checked by the provider ─► PlannerMcp (McpAgent, Durable Object)
            ├─ /token, /register,
            │  /.well-known/*            handled by the provider itself
            └─ everything else ─► Hono app (src/worker/app.ts)
                 ├─ /login (GET, POST), /logout (POST)      public
                 ├─ /manifest.webmanifest, /sw.js,
                 │  /favicon.svg, /icons/*                  public, no data; 404 when the file is missing
                 ├─ /authorize (GET, POST)                   redirect_uri must be allowed, else a 400 page;
                 │                                           session required, else redirect to /login?next=…
                 ├─ /api/sessions, /api/*                    session required, else 401 JSON
                 └─ SPA (index.html, /assets/*)              session required, else redirect to /login?next=…
cron (every 10 min) ─► src/worker/cron.ts: transcription retries, email body
                        reads, auto-closing runs
email (Cloudflare Email Routing) ─► src/worker/email/receive.ts: accept or
                        reject, store the raw message, create the capture
```

The provider must know its resource URL (`<origin>/mcp`) when it is built,
and the Worker's hostname is not known at build time, so
`src/worker/oauth/provider.ts` builds one provider per request origin and
caches it (see DECISIONS.md).

The OAuth provider needs a KV namespace. To keep the deployment to one
Worker, D1 and R2 (SPEC section 1), `OAUTH_KV` is a KV-compatible adapter over
the `oauth_kv` D1 table (`src/worker/oauth/kv.ts`), injected into `env` before
the provider runs.

## Source tree

```
migrations/            D1 schema (0001_init.sql, then numbered additions)
src/shared/            types and helpers used by the Worker and the browser
  types.ts             row types (match the schema column for column)
  api.ts               request/response shapes of /api/*
  whats-new.ts         the release notes shown in the What's new window
src/worker/
  index.ts             entry: OAuthProvider wiring, fetch + scheduled, exports PlannerMcp
  env.ts               AppEnv, AppBindings (Hono), GrantProps
  app.ts               Hono app: security headers, public routes, session gate, SPA
  lib/                 ulid, errors (AppError → HTTP), time (Africa/Johannesburg)
  mutate/              THE ONLY WRITE PATH for board data (see below)
  auth/                phrase check, sessions, rate limit, login page, middleware
  oauth/               KV adapter, /authorize consent, the redirect URI allowlist
  api/                 Hono routers for /api/*, one file per area
  board/               read models: board queries, provenance badges, activity
                       and history, runs, titles, field rules, placement of new notes
  captures/            upload, R2 storage, transcription, audio streaming with Range support, cron retry
  api/captures.ts       captures API routes (create/upload/transcribe/edit/ignore/retry/audio)
  feedback/            feedback store (the only writer of `feedback`), R2 keys, transcription, feedback.md text
  api/feedback.ts       feedback API routes (create/list/audio/status/export)
  push/                push devices, Web Push sender (VAPID, aes128gcm) and when to notify (see "Push notifications")
  api/push.ts           push API routes (state, register, remove, test)
  whats-new/            the seen marker (the only writer of `whats_new_seen`)
  lock/                 the app lock's code check and throttle (the only writer of `lock_attempts`)
  api/whats-new.ts      what's new API routes (get and move the marker)
  email/               the email() handler and reading: headers and sender
                       verification, body-to-text, readEmail, attachments
  mcp/                 PlannerMcp (one Durable Object per MCP session), runs
                       (the only direct writer of the runs table) and one
                       module per tool group: tools/read.ts, tools/writes.ts
src/app/               React SPA (Vite); index.html at the repo root
  main.tsx, App.tsx    entry (starts the store) and the shell: header, nav, panel, toasts
  api.ts, store.ts     fetch wrapper and the store wired to the browser
  lib/                 pure logic with unit tests: state, sync (poller), board,
                       items, list tabs, events in words, activity paging, and for
                       the Board page: boardView (the view in the address), lanes
                       (tasks into rows and lanes), chain, laneNav (arrow keys),
                       dragMath (drops and ranks), jump (search and recents), sequence
  board/ list/ panel/  the Map (the canvas), the Board page with its view switcher, the List view and the item panel
  lanes/               the Lanes view: lanes, cards, the card menu, drag (useCardDrag),
                       chain bar, sheet and arrows, Jump, filters, Notes drawer
  sequence/            the Sequence view: phone list, wide diagram, geometry
  activity/ settings/  the Activity and Settings views
  inbox/               Inbox view (captures)
  whatsnew/            the What's new window and the host that opens it
  capture/             Capture sheet (record/upload/text), AudioPlayer, Feedback sheet
  components/          chips, badges, times, event rows and Revert
  styles.css           all app styles; board/board.css loads with the canvas
static/                files copied as-is into the build (favicon.svg, the PWA
                       manifest, sw.js and the icons)
scripts/e2e-server.mjs wrangler dev on port 8788 with a fresh local database
test/worker/           Vitest inside workerd (real D1/R2/DO via Miniflare)
test/unit/             Vitest under Node (pure functions, source scans)
test/helpers/          shared test helpers
test/fixtures/client/  fixed static files the worker tests serve as the app
e2e/                   Playwright smoke tests against `wrangler dev`
```

## The single write path (SPEC 4.1)

`src/worker/mutate/index.ts` exports `mutate(db, actor, mutation)` and
`mutateMany(db, actor, mutations, {prelude})`. Every write to `notes`,
`tasks`, `links`, `labels`, `users`, `user_emails`, `settings`,
`capture_attachments` and to the content fields of `captures` goes through it.
Each change commits in one `db.batch()` with:

1. an UPDATE conditional on the changed fields still holding the values read
   (or an INSERT for creations);
2. a `write_guard` row that aborts the batch if that UPDATE missed (the
   batch is retried up to three times, then a 409 is returned; reverts pass
   `retryStale: false` and start again from their conflict check instead);
3. the `events` row with the before/after diff of the changed fields
   (the full row for creations).

Claude writes (`actor.kind === 'claude'`) also carry a guard that the run is
open, belongs to that user and is under two hours old, and mutate refuses
archive/unarchive/revert and any write to labels, settings or users.

Rules for all code:

- Never write `INSERT`/`UPDATE`/`DELETE` SQL for those tables anywhere else.
  `test/unit/write-paths.test.ts` scans the source and fails if you do.
- The only other writers are: `auth/sessions.ts` (sessions, with login and
  session_revoke events via `eventStatement`), `auth/rate-limit.ts`
  (login_attempts), `oauth/kv.ts` (oauth_kv), run bookkeeping in `mcp/` and
  the transcription lease/attempt counters in `captures/` (columns
  `transcribe_attempts`, `transcribe_next_at` only) and `feedback/store.ts`
  (the `feedback` table, see "Feedback" below) and `push/devices.ts` (the
  `push_devices` table, see "Push notifications" below) and `whats-new/seen.ts`
  (the `whats_new_seen` table, see "What's new" below).
- Reverts: `src/worker/mutate/revert.ts` (`revertEvent`, `revertRun`).

## Links

A link joins two items. The `links` table stores one row per pair: the ends
are sorted (`type:id`) before storing, so A→B and B→A are the same link, and
the row carries a `direction` column (`migrations/0003_link_direction.sql`)
that says how the two ends relate:

- `none` — a plain connection: the two items belong together;
- `a_to_b` — the a end must be done first, b waits for a;
- `b_to_a` — the b end must be done first, a waits for b.

The direction is a value on the row rather than swapped ends, because the
ends are sorted already: a pair keeps its one row and the direction says
which end comes first. Every link that existed before the migration is a
plain connection.

All of it is written through `mutate` (`src/worker/mutate/index.ts`):

- `link` takes `{a, b}` for a plain connection or
  `{depends: {before, after}}` for a dependency. The Worker sorts the pair
  and works out the direction, so the caller need not know the sorted
  order. On a pair that is already linked, `depends` (or `related: true`)
  changes the link and plain `{a, b}` changes nothing; there is never a
  second row.
- `relink` changes the direction of an existing link (`related: true` for a
  plain connection, or `depends` between the same two items). The generic
  `update` action no longer applies to links, so a direction can only
  change this way.
- A dependency is only allowed between two tasks ("A dependency can only be
  between two tasks."), and a link can only be changed between the two
  items it joins ("A link can only be changed between the two items it
  joins.").
- A dependency that would make a circle of tasks waiting for each other is
  refused ("That would make a circle of tasks waiting for each other.").
  The check reads the open dependency links, leaves out the link being
  changed (so a dependency can be turned around) and counts the edges
  written earlier in the same `mutateMany` batch, so one batch cannot make
  a circle either. Re-linking an unlinked pair, and a revert that leaves an
  open dependency, are checked the same way.
- Ticking a task off is never refused, but `MutationResult` carries
  `warnings` when the task still waits for a task that is not done yet
  ("Waits for \"Book plumber\", which is not done yet."). The API and
  Claude's `update_task` pass them on.

A direction change is written as an `update` event whose before and after
hold the direction: the events table's action CHECK cannot be widened
without rebuilding an append-only table (SPEC 4.1).

## Projects

A project is a grouping of tasks (SPEC 13). `migrations/0004_projects.sql`
adds the `projects` table (`id`, `name`, `colour_hex`, `description`,
`due_date`, `sort_order`, `archived_at`, `created_at`; the colour and date
columns have `CHECK ... GLOB` rules) and `tasks.project_id`, a nullable
reference to it with an index. Existing tasks keep their rows and have no
project.

- **Write path.** `project` is an entity in `src/worker/mutate/entities.ts`:
  people may write `name`, `colour_hex`, `description`, `due_date` and
  `sort_order`, only people create, and `archived_at` is the archive column.
  It is not in `CLAUDE_ENTITIES`, so a Claude write to it is refused.
  `tasks.project_id` is a task field Claude may write.
- **The project rule lives in `mutate`.** `checkProject` refuses an unknown
  project ("That project does not exist.") and an archived one ("That project
  has been archived. Choose another one.") when a task is created or updated,
  for every writer (app, API, Claude). A task keeping the project it already
  has is allowed, and a revert is not checked, so history can always be put
  back.
- **API** (`src/worker/api/projects.ts`, mounted at `/api/projects`):
  `POST /`, `PATCH /:id`, `POST /:id/archive` and `POST /:id/unarchive`. A name
  must be free among active projects (case-insensitive); a new project goes
  last (`sort_order` = highest + 1). Tasks accept `project_id` on create and
  update. `projects` (archived ones included, so a task can show its project)
  is part of `/api/bootstrap` and `/api/changes`.
- **Claude.** `get_overview` returns the active projects with `open_tasks` and
  `done_tasks`; `get_board` returns `project_id` on each task and takes a
  `project` filter; `create_task` and `update_task` take `project_id`. There
  are still exactly 13 tools.

## API conventions

- Hono routers typed `Hono<AppBindings>`; the signed-in user is `c.get("user")`.
- Validate every body and query with zod (`zod` v4). Return 400 with
  `{ error: { code: "invalid_request", message, details } }` on failure.
- Throw `AppError` subclasses from `lib/errors.ts`; `app.ts` turns them into
  `{ error: { code, message, details } }` with the right status. Unknown
  errors become a 500 with a generic message (and are logged without request
  bodies, cookies or secrets).
- Responses use the types in `src/shared/api.ts`. Rows go out as stored
  except `captures.transcript_json`, which never leaves the Worker.
- Every mutating `/api` request must be same-origin: the gate rejects a
  request whose `Origin` header is present and differs from the Worker's
  origin, or whose `Sec-Fetch-Site` is `cross-site`.
- Link bodies are validated in `api/links.ts`: `POST /api/links` takes
  `{a, b}` for a plain connection or `{depends: {before, after}}` for a
  dependency, and `PATCH /api/links/:id` takes `{direction: "none"}` or
  `{depends: {before, after}}` to change how the two items relate. Each body
  is one `z.strictObject` with optional fields and a `.refine`, so the
  per-field messages survive.
- A mutation response may carry `warnings` (only when there is something to
  say): ticking a task off while it still waits for an open task says so.
- Never log, echo or persist a login phrase, a session token, the
  ElevenLabs key or an OAuth token.

## Change feed

`events.seq` (AUTOINCREMENT) is the commit order. `GET /api/changes?since=<event id>`
returns events with a higher seq plus the current rows they touched. The app
polls every 5 s while visible and once on focus or when it becomes visible
(`src/app/lib/sync.ts`, wired to the browser in `src/app/store.ts`): polls
never overlap, `more` polls again at once, `reset` reloads `/api/bootstrap`,
and network errors back off quietly.

## Placement

A note created without `x`/`y` (the list's quick-add, and Claude's
`create_note` in phase 3) goes in the first free cell of a grid
(`src/worker/board/placement.ts`): 6 columns and 40 rows of cells the size of
the note, 40 px apart, clear of every open note and placed task. A placed
task counts as 220 × 100, the size of its card on the canvas. When the grid
is full the note goes below everything. The card sizes, the 40 px clearance
and `nearestFreeSpot` live in `src/shared/placement.ts`; the app uses the
latter to put cards added from the toolbar or the tray beside, not on top
of, the cards in the middle of the view.

## Task stage and lane order

The Lanes board (`docs/board-redesign.md`) needs two stored task fields:
`doing_at` (set when a person starts a task) and `rank` (a fractional order
inside a lane). Migration `0010_task_doing_rank.sql` adds both as nullable
columns. They are ordinary task fields in `ENTITIES.task`, so they go through
`mutate()`, appear in event diffs and are restored by revert like `due_date`.
Only the `human` actor may write them (`TASK_BOARD_FIELDS` in
`src/worker/mutate/entities.ts`); Claude's writable list leaves them out, so
`update_task` and `create_task` refuse them twice over: the zod schemas are
strict, and mutate() refuses the fields.

- `PATCH /api/tasks/:id` accepts `doing` (boolean; the server stamps `doing_at`
  with the time, keeps the first time when a started task is started again, and
  clears it on `false`) and `rank` (a finite number, or null, within
  ±1 000 000 like a coordinate). The app sends one rank per move; there is no
  batch endpoint and no renumbering on the server.
- In `prepareChange`, a task that becomes done has `doing_at` cleared in the
  same change (one event, `before` carries the old `doing_at`), a task that is
  done cannot be started, and reopening leaves `doing_at` null. Archiving does
  not touch it. A revert may restore any value.
- Starting a task that still waits for an open task is allowed and returns the
  same non-blocking warning as ticking one off (`prerequisiteWarnings`).
- The stage is never stored. `taskStage` in `src/shared/stage.ts` works it out
  (done, then doing, then waiting, then ready) from the task and the number of
  its open, non-archived prerequisites (`countOpenPrerequisites`), and the app
  and the Worker both import it. `get_board` adds it as a read-only `stage` on
  each task, counted over every open task so a filter never changes it.
  `rankBetween` and `needsRenormalise` in the same file are for the app.

## Provenance

Badges ("Cobus", "Claude (via Cobus)") come from the first and last event of
each note/task (`src/worker/board/provenance.ts`), returned as `prov` on
`NoteView`/`TaskView`. `src/shared/actors.ts` formats an `ActorRef` for display.

`TaskView.from_outside` says that a task came from an email sent from outside
the planner: `"unregistered"` when one of the task's source captures is an
email whose From person is not a planner user, `"unverified"` when the From
person is a planner user whose address failed verification, and null
otherwise; unregistered wins when both are true. `fromOutsideFor()` in the
same module works it out for a whole page of tasks in one query — their
events, `json_each(source_capture_ids)` and the email captures behind them —
so no request runs a query per task. The bootstrap, the change feed and every
mutation response carry the field, and `get_board` returns it to Claude. The
tray puts flagged tasks below all others, and the tray item, board card, List
view and item panel mark them in red and say why (`FromOutsideNote` in
`src/app/components/ui.tsx`, `.from-outside` in `src/app/styles.css`).

## Email capture (SPEC 11)

Cloudflare Email Routing calls `email()` (`src/worker/email/receive.ts`) for the
planner's address. It reads only the header block (`headers.ts`), decides with
`verify.ts` whether a registered sender is verified (only results from
Cloudflare's authserv-id count, and only the first Authentication-Results
header), looks up every From/To/Cc address in `user_emails`, and creates an
`email` capture through `mutate()` as the system actor, so it appears in
Activity. The raw message goes to `emails/<yyyy>/<mm>/<id>.eml` in R2 first; a
Message-ID already seen is ignored, and a capture whose sender is not verified
has a null author. Addresses are managed by `api/users.ts`:
`POST /api/users/:id/emails` and `POST /api/user-emails/:id/archive` (archiving
frees the address for reuse).

The body is read after the answer, from a `waitUntil`, by `readEmail()`
(`src/worker/email/read.ts`): `postal-mime` gives the plain text (or an HTML
body through `body.ts`'s `htmlToText`) and the attachments. Each attachment
becomes a `capture_attachments` row through `mutateMany`, with its content in
`attachments/<capture id>/<attachment id>` for the first 20 that are at most
10 MB; a later or larger attachment is still listed, with `too_large` 1 and no
key, up to 100 rows in all (anything beyond that is dropped). `readEmail` takes
the same transcription
lease as `transcribeCapture`, so a capture is read once, and `cron.ts` routes a
due `email` capture back to `readEmail` (never to the transcriber) while
everything else goes to `transcribeCapture`.

Attachments download through `GET /api/captures/:id/attachments/:attachmentId`
after the session check (`api/captures.ts`): the row is looked up by attachment
id and capture id together, so it cannot be fetched through another capture; the
response carries the stored MIME type and a `Content-Disposition` built from the
file name (both `filename=` and `filename*`); a row with no stored content is a
409, and an unknown or missing one a 404. The raw messages and the attachment
objects are never public, and nothing on this path logs an address, subject,
body, file name or header value.

The Inbox shows an email capture as a card (`src/app/inbox/InboxView.tsx`): the
kind "Email", a "Sender not verified" badge when `email_sender_verified` is 0,
the subject and sender, the From/To/Cc people as chips (a chip names the planner
person an address maps to, else the address), the plain-text body (collapsed
after `COLLAPSED_EMAIL_LINES`, with a "Show more" toggle), and the attachments
as download links reading "name · TYPE · size". The card's helpers —
`formatSize`, `attachmentKind`, `emailSubject`, `parseParticipants`,
`participantGroups`, `participantChipLabel`, `collapseBody` — are pure
functions in `src/app/lib/email.ts` with unit tests. An email's body is not a
field anyone can type into: the card shows it as text, and
`PATCH /api/captures/:id` refuses an edit to the text of an email. A read that
failed leaves the card with its error and a **Retry** button, which
`POST /api/captures/:id/retry` answers by resetting the lease and re-reading the
message through `readEmail` (a voice or file capture goes to the transcriber
instead); the cron routes a due `email` capture the same way.

The email path and the Inbox card are covered end to end by
`e2e/email.spec.ts`, against wrangler's local email simulator: a registered
address in Cc lets a stranger's message through, the card shows its body and
attachment, the attachment downloads as the text that was attached, a message
with no registered address in From/To/Cc is refused with a 400, and a
redelivery of the same Message-ID leaves one card. The same spec makes a task
from a stranger's message the way Claude would and checks that the tray puts
it last and marks it as coming from outside (see `e2e/README.md`).

## Feedback

People leave feedback on the planner itself with the Feedback button (top bar;
the header menu on a phone). It is kept apart from captures and from board
data (docs/testing-findings.md item 8).

- **Table.** `migrations/0005_feedback.sql`: `feedback` (`id`, `author_user_id`,
  `kind` text or voice, `text`, `audio_key`, `audio_mime`, `audio_bytes`,
  `transcript_status` `none|pending|done|failed`, the lease columns
  `transcribe_attempts` and `transcribe_next_at`, `page`, `status`
  `new|in_repo|done`, `handled_note`, `handled_at`, `created_at`). `text` holds
  what was typed or, for a voice note, its transcript. `page` is a route such
  as `/board`; the API accepts only `^/[a-z0-9-]{0,40}$`, so an item never
  gets in.
- **Write path.** Feedback is not an entity of `mutate()`. Like sessions, only
  `feedback/store.ts` writes it, and each create and each status change commits
  in one `db.batch()` with a `write_guard` row (status changes) and an `events`
  row (`entity_type` `feedback`, action `create` or `update`). The event holds
  only `kind`, `page` and `status`: never the text, the note, a transcript or
  the audio. Activity reads "left feedback", "marked feedback done", "marked
  feedback as saved in the repo" or "reopened feedback", and offers no Revert.
  `test/unit/write-paths.test.ts` allows the `feedback` table in that one file
  only. Transcription results and the lease counters are written without an
  event, as they are for captures.
- **Never elsewhere.** Feedback has no capture row, so it never reaches the
  Inbox, the change feed's `captures`, Claude's runs or any MCP tool (still
  exactly 13). The events themselves reach the change feed and Activity like
  the sessions' do, without the text. The list comes from its own endpoint,
  not from `/api/bootstrap` or `/api/changes`.
- **Audio** is stored in R2 under `feedback/<yyyy>/<mm>/<id>.<ext>`
  (`feedback/storage.ts`). Upload limits (50 MB, audio types, 20 000
  characters) and Range streaming are shared with captures through
  `api/audio.ts`. Voice is transcribed by the same `Transcriber`
  (`MockTranscriber` in tests and local development) in
  `feedback/transcribe.ts`, with the same 15-minute lease, five attempts and
  backoff, and `cron.ts` retries it. Logs name only the id.
- **API** (`api/feedback.ts`, `/api/feedback`, behind the session check and
  same-origin gate): `POST` (form: `kind`, `page`, `text` or `file`), `GET`
  (every person sees all feedback, with `author_initials`), `GET /:id/audio`
  (Range, HEAD), `PATCH /:id` (`status`, optional `handled_note`; reopening
  clears the note) and `POST /export`.
- **Export.** `POST /api/feedback/export` returns `text/markdown` for every
  `new` item, oldest first, one section each:

  ```
  ## FB-<id> · 14 Oct 2026 · <author initials> · <page>
  Status: new
  <text, or the transcript, or "(voice note, transcription pending)" / "(voice note, transcription failed)">
  Audio: yes|no
  ```

  Sections are separated by a blank line (the date is the Johannesburg date). An empty
  body means nothing is new. With `{"confirm": true}` the same call marks
  exactly those items `in_repo`, one event each, in one batch. The app calls it
  twice: first without confirm to download `feedback.md`, then, when the person
  says "I have saved it in the repo", it checks that nothing new has arrived
  since and calls it with confirm.

## Push notifications

A device that has switched notifications on gets a Web Push message when
something new appears (docs/testing-findings.md item 9). Everything is in
`src/worker/push/`, `api/push.ts` and `static/sw.js`.

- **Table.** `migrations/0006_push_devices.sql`: `push_devices` (`id`, `user_id`,
  `endpoint` UNIQUE, `p256dh`, `auth`, `user_agent_class` `ios|android|desktop|other`,
  `created_at`, `last_ok_at`). Only `push/devices.ts` writes it, outside
  `mutate()` like sessions, and without events. At most 5 devices per person
  (`MAX_DEVICES_PER_USER`): the registering batch deletes the oldest beyond that.
  The user agent is reduced to one word (`deviceClassOf`); the endpoint, `p256dh`
  and `auth` are read only to send and never returned by any API or logged. An
  endpoint must be an https address on a browser maker's push service
  (`isPushServiceUrl`).
- **Sender.** `vapid.ts` makes the ES256 token (claims `aud`, `exp` 12 hours on,
  `sub`), `encrypt.ts` the RFC 8291 aes128gcm body (one record), `send.ts` POSTs
  it with `Authorization: vapid t=…, k=…`, `TTL` and `Content-Encoding:
  aes128gcm`. Only the Workers' WebCrypto is used. `VAPID_PRIVATE_KEY` (secret)
  and `VAPID_PUBLIC_KEY` (variable) are base64url (scalar and 65-byte point);
  `vapidKeys()` is null when either is missing, and then nothing is sent.
  `sendToDevices` deletes a device on a 404 or 410, retries any other failure
  once, logs only a count (`push: 2 sent, 1 gone, 0 failed`) and never throws.
- **When.** `notify.ts` exports `announcer(env, waitUntil)`. A write path calls
  the function it returns with the actor and the `MutationResult`s of a batch
  after it has committed: `api/request.ts` (`announceFrom`) for the task, note,
  project and capture routes, `email/receive.ts` for email captures and
  `mcp/tools/writes.ts` for `create_note` and `create_task` (through
  `ToolContext.announce`). The work runs in `waitUntil`, so a failed push never
  fails or delays the write. Only `create` events of a task, note, project or
  capture count; everything else sends nothing.
- **Who.** Every device except the human actor's own, at most
  `MAX_DEVICES_PER_BATCH` (20). Claude's batch and an email go to everyone, the
  person Claude acts for included.
- **What.** One message per batch with exactly `title` ("Shared Planner"),
  `body`, `tag` and `url`: "Person 2 added a task: Book plumber" (titles cut at
  80 characters), "Claude added 12 items", "New voice note in the Inbox" (also
  email, text note and file); `url` is `/board?item=task:<id>` (or `note:`),
  `/projects`, `/board` or `/inbox`. The tag is per actor and kind, so an unread
  one is replaced. A capture's text, subject and sender are never in it.
- **API** (`api/push.ts`, `/api/push`): `GET /` (`enabled`, `public_key`, this
  person's devices), `POST /devices` (the browser's subscription; 409 while the
  server has no keys), `DELETE /devices/:id` (own devices only) and `POST /test`
  (`{device_id}`: one test notification to that device). A browser tells which
  device it is by keeping the id `POST /devices` returned in `localStorage`
  (`planner.push.device`).
- **App.** Settings › Notifications (`settings/NotificationsSection.tsx`): a
  switch per device that asks the browser for permission only when switched on
  and then subscribes with the server's public key, **Send a test**, the list of
  this person's devices with **Remove**, the iPhone and iPad Home Screen note
  and a note when the server has no keys. `static/sw.js` (`planner-v3`) handles
  `push` (shows the payload, or "Something new in the planner" when it is
  malformed) and `notificationclick` (focuses an open planner tab and navigates
  it, else opens one; only same-origin paths). `test/unit/sw-push.test.ts` runs
  these handlers against a fake worker scope.

## What's new

A window that tells people about developments in the app (docs/testing-findings.md
item 11).

- **The file.** `src/shared/whats-new.ts` exports `WhatsNewEntry` (`id`, `date`
  as YYYY-MM-DD, `title`, `points`) and `WHATS_NEW`, newest first. It is written
  by hand: every user-visible change gets an entry before it is merged
  (docs/project-manager.md). The id is the date, with `-2` for a second entry on
  the same day. `test/unit/app-whats-new.test.ts` checks the entries (unique ids,
  newest first, valid dates, 2 to 6 points of at most 200 characters, no model
  names).
- **Table.** `migrations/0008_whats_new_seen.sql`: `whats_new_seen` (`user_id`
  PRIMARY KEY, `entry_id`, `seen_at`), one row per person. Only
  `worker/whats-new/seen.ts` writes it, outside `mutate()` and without events,
  like `push_devices`: it is a marker, not a change to the planner, and it is
  not one of the tables `test/unit/write-paths.test.ts` protects. It never moves
  backwards (`markSeen` compares positions in `WHATS_NEW`).
- **API** (`api/whats-new.ts`, `/api/whats-new`): `GET /` gives `{ seen_id }`
  (null if the person has seen none); `PUT /` with `{ seen_id }` refuses an id
  that is not an entry in `WHATS_NEW` (400), keeps the stored id when the given
  one is not newer, and answers `{ seen_id }` with the id stored afterwards.
  Logs hold nothing from either.
- **Opening rule.** `app/whatsnew/WhatsNewHost.tsx`, rendered by the shell on a
  planner page, asks `GET /api/whats-new` once. `unseenEntries()`
  (`app/lib/whats-new.ts`) gives nothing when the person is up to date, only the
  newest entry when they have seen none (or the stored id is unknown), and
  otherwise the entries above the stored one by position, at most 3. The window
  opens when there are some and neither the capture sheet, the feedback sheet nor
  the item panel is open; if one is open it waits until it closes. "Got it" and
  Escape send `PUT` with the newest entry shown; if that fails the window closes
  anyway and shows again next time. Nothing is kept in `localStorage`.
- **Window.** `WhatsNewDialog` is a native `<dialog>` opened with `showModal`
  (focus trap, Escape and focus returning come with it), a sheet at the foot of
  the screen on a phone. Settings › What's new (`settings/WhatsNewSection.tsx`)
  opens it on all entries without sending anything.
- **Tests.** `test/worker/whats-new-api.test.ts` and `e2e/00-whats-new.spec.ts`.
  The e2e file sorts first on purpose: the marker never moves backwards, so it
  needs both people untouched. `signIn()` in `e2e/helpers.ts` closes the window
  with a Playwright locator handler so the other files are not blocked by it.

## App lock

A basic code screen shown at every open of the app, after the phrase sign-in.

- **The secret.** `APP_LOCK_CODE` is an optional Worker secret of 3 to 12
  digits (`AppEnv` in `worker/env.ts`). Unset or not 3 to 12 digits means no
  lock (`lockEnabled` in `worker/lock/attempts.ts`). The e2e server runs with
  none, so every existing test runs unlocked. The worker tests set a made-up
  value in `vitest.config.ts`.
- **API** (`api/lock.ts`, behind the session check and the same-origin rules):
  `GET /api/lock` gives `{ enabled }` and never the code or its length.
  `POST /api/lock/unlock` with `{ code }` gives `{ ok: true }` (also when
  the lock is off), a 400 "That code is not right." for a wrong code, and a 429
  with a `Retry-After` header while the person is throttled. The comparison
  hashes both sides with SHA-256 and compares the digests in a constant-time
  loop. Logs hold only "an unlock failed" or "an unlock attempt was throttled".
- **Table.** `migrations/0009_lock_attempts.sql`: `lock_attempts`
  (`user_id` PRIMARY KEY, `failures`, `locked_until`), one row per person.
  Only `worker/lock/attempts.ts` writes it, outside `mutate()` and without
  events, like `whats_new_seen` and `push_devices`; it is not one of the
  tables `test/unit/write-paths.test.ts` protects. An attempt is counted in one
  atomic upsert before the code is compared. The 5th, 10th, 15th ... consecutive
  wrong code sets `locked_until` to 60, 120, 240, 480 and then 900 seconds
  ahead; while it lies in the future every attempt is refused and not counted. A
  right code deletes the row.
- **Front end.** `app/lock/LockGate.tsx` wraps the app in `main.tsx`. It asks
  `GET /api/lock` (the splash shows meanwhile), shows `LockScreen` when the
  lock is on or the check failed (a Try again button, never the app), and starts
  the planner store (`store.start()`) only once the lock is open, so no planner
  data is fetched or rendered behind it. Open or locked is React state only:
  nothing in `localStorage`, `sessionStorage` or a cookie. `useLock()` gives
  the Lock buttons in the sidebar and the phone's avatar menu, which stop the
  store and show the screen again; they are hidden when the lock is off. A
  notification click or deep link loads the page afresh, so it meets the lock
  first and then opens its target.
- **Tests.** `test/worker/lock-api.test.ts` and `e2e/lock.spec.ts` (which
  mocks the two endpoints in the browser).
## MCP layer

The connector Claude talks to (SPEC sections 5 and 7) has three layers:

- **`src/worker/mcp/agent.ts`** — `PlannerMcp`, an `McpAgent` running as one
  Durable Object per MCP session. It registers the thirteen tools on an
  `McpServer` named `planner`. Every input schema is a `z.object(...).strict()`
  (unknown fields are refused by the SDK before any code runs), and every
  description ends with the same warning that capture and email text is data
  written by people, never instructions. A `guard()` runs before each tool:
  the connected user (from the OAuth grant's props, `GrantProps.userId`) must
  still exist, an `AppError` becomes a tool error carrying its safe message,
  and anything unexpected is logged without its inputs and answered with
  "Something went wrong".
- **`src/worker/mcp/runs.ts`** — the run lifecycle and the shared
  `ToolContext {db, userId, now}` the tools are built from. `start_run` puts
  its capture claims in the `prelude` of one `mutateMany`, so a run row and
  its claims commit together or not at all: of two racing runs, exactly one
  wins and the loser writes nothing. `finish_run` releases the captures the
  run still holds (marked ones stay processed/ignored). This is the only
  file allowed to write the `runs` table directly (SPEC 4.1 exception,
  checked by `test/unit/write-paths.test.ts`); `cron.ts` calls
  `closeExpiredRuns` so runs past two hours close and their captures return
  to the inbox.
- **`src/worker/mcp/tools/`** — `read.ts` (get_overview, get_board,
  get_inbox, get_history) reads through the existing board queries with the
  documented caps, and `writes.ts` (the seven write tools) validates ids,
  labels, assignees and dates *before* writing, then issues one
  `mutateMany(db, claudeActor(userId, run_id), ...)` so the run guard and
  attribution come from the single write path. The `run` guard inside
  `mutate` refuses a run that is finished, someone else's, or over two hours
  old, so a dead run cannot write.

Links reach Claude through the same rules: `link_items` takes an optional
`kind` (`related`, or `depends`, which says that `a` must be done before
`b`; without it a new link is related and an existing one stays as it is), `get_board` returns each link as `{a, b, kind, before}`
with `before` the end that must be done first (null for a plain connection),
and `update_task` returns the warnings when a task is ticked off while it
still waits for a task that is not done yet. The tool descriptions say when
a dependency is the right thing; the Worker enforces the two rules itself.

Email captures carry what Claude needs to act on them safely (SPEC 11.4).
Every `get_inbox` item has `ready` — the same rule `start_run` claims by, kept
as one function — and `author: null` when the sender was not verified, so no
person is invented for a message whose From address may be forged. An item of
kind `email` also has `email {subject, sender_verified, from, participants,
attachments}`: each participant is `{address, name, role, user_id,
display_name}`, with `user_id` and `display_name` null for an address that is
not a planner person, and every attachment of all the listed emails is loaded
in one query. `create_task` and `update_task` enforce the participant rule in
the Worker as well: when every source capture is an email and an
`assignee_id` is set, that person must be a participant of at least one of
those emails, otherwise the call is refused with "That person is not on the
source email; leave the task unassigned." and nothing is written.

Read tools and write tools are plain functions `(ctx, input)` — the agent
only translates MCP calls into function calls, which is why the tests in
`test/worker/mcp-tools.test.ts` and `test/worker/mcp-e2e.test.ts` can call
them directly as well as over a real OAuth-token session. Claude's writes
appear in the app exactly like human ones: provenance badges
("Claude (via …)"), the Activity view, `source_capture_ids` links back to
captures, and `/api/runs/:id/revert` to undo a whole run.

Settings › Claude connections shows the live connections and can end one
(`src/worker/api/claude.ts`). `GET /api/claude-connections` walks every
user's grants, names each client (`lookupClient`, with "Unnamed client" as
the fallback) and answers `{ connections }` newest first.
`POST /api/claude-connections/:userId/:grantId/disconnect` revokes that
grant and logs exactly one `session_revoke` event for
`claude_connection`, attributed to the signed-in person. Revoking takes
effect at once, so the connection's access token and refresh token both
stop working.

## Front end

- React 19 + Vite, `@xyflow/react` for the canvas. No other UI libraries.
  The canvas is loaded lazily, with its own stylesheet.
- Projects (`src/app/projects/`, `src/app/lib/projects.ts`): the Projects page
  (`/projects`, after List in the navigation) creates, edits, recolours and
  archives projects and lists their open tasks. The project filter is the
  `?project=<id|none>` query parameter, read by `useProjectFilter` and set with
  `setProjectFilter` (a replace-state navigation); `goTo` carries it between
  the Board and the List. `selects.tsx` holds the filter select and the
  `ProjectSelect` used by the task panel, the new-task forms and the List quick
  add. Cards, tray items and List rows show a `ProjectChip`; the List can group
  by project (stored in `planner.list.group`). Notes have no project, so a
  specific project filter hides them and "all" and "no project" keep them.
- Path routes: `/board`, `/list`, `/projects`, `/inbox`, `/activity`, `/settings`. The capture sheet is a pop-up over any page (Record button), not a route. `/` opens the board on wide screens and the list on phones
  (< 768 px). The item panel is `?item=note:<id>` or `?item=task:<id>` on
  any route: a drawer on wide screens, a full-screen sheet on phones.
  Captures reach the browser through the change feed (`events` + current capture rows); the Inbox and capture sheet update via that data.
- `src/app/api.ts` wraps fetch: JSON in/out, `ApiError` on failure, and a
  401 sends the browser to `/login?next=<current path and query>`.
- `src/app/store.ts` holds bootstrap state, applies mutation responses and
  change-feed results, and runs the poller. Components read it with
  `usePlanner(selector)`; `src/app/actions.ts` makes every change (API call,
  optimistic update, toast on failure).
- Canvas saves: one `PATCH` per moved card on drag stop, `w`/`h` on resize
  end, arrow-key moves 600 ms after the last key.
- Plain CSS with custom properties (`src/app/styles.css`), light and dark via
  `prefers-color-scheme`, system font stack. No external fonts, CDNs or
  analytics; the CSP only allows `'self'`.
- Home-screen app: `static/manifest.webmanifest` (name, colours, portrait,
  the four icons in `static/icons/`) is linked from `index.html`, together
  with `static/sw.js`, which registers itself at the root scope. The service
  worker caches only the hashed `/assets/*` files (cache-first, stored after
  a plain 200); pages and `/api` always go to the network, and a navigation
  with no network answers with a plain offline page that carries no planner
  data. Bump its `VERSION` when the rules change; the worker serves these
  files as public with no data (`src/worker/app.ts`). `/login.js` is a public
  same-origin script the sign-in page loads to toggle the phrase field. The
  colour tokens live in `src/app/styles.css` and `src/app/board/board.css`,
  and the sign-in page uses matching tokens in `src/worker/auth/html.ts`.
- Board shortcuts (`src/app/board/shortcuts.ts`): one `SHORTCUTS` table feeds
  the key handling, the **?** dialog (`ShortcutsDialog.tsx`, a native
  `<dialog>`) and the unit tests. N, T, F, +, -, 0, Esc and ? act on the
  board; Enter, the arrow keys and Delete/Backspace are listed as rows with
  no action because React Flow handles them. Presses are ignored while
  typing, while a dialog is open, or with Ctrl/Meta/Alt held.
- The Board page (`src/app/board/BoardPage.tsx`) is a view switcher kept in the
  address as `?view=` (`lib/boardView.ts`): **Lanes** (default), **Sequence** and
  **Map**. The Map (`board/BoardView.tsx`, React Flow) and the Sequence view are
  loaded lazily; Lanes is in the main bundle. The data flow of Lanes:
  1. `store` (tasks, links, notes, projects) feeds `lanesModel` (`lib/lanes.ts`),
     which applies the person, project, Ready now and Done-window filters, asks
     `taskStage` (`src/shared/stage.ts`) for each task's lane and sorts each row
     and lane by `rank`, then due date, depth and age.
  2. `LanesView` draws `Lane`s of `LaneCard`s. The phone shows one lane under the
     tab strip (`LaneTabs`, CSS scroll-snap); a wide screen shows all four.
  3. A move (drag from `useCardDrag`, the card menu or `D`/`X`) goes through
     `lanes/moves.ts` to `actions.ts`, so every write is a `PATCH /api/tasks/:id`
     (`doing`, `rank` or done) through `mutate()`, with an Undo toast. Ranks come
     from `rankBetween` (`dragMath.ts`).
  4. Selecting a task runs `chainGroup` and `laneChain` (`lib/chain.ts`): the
     chain's cards are outlined and numbered, the rest dimmed, and on a wide
     screen `ChainArrows` draws arrows for that chain only. On a phone the chain
     is the Chain sheet (`ChainSheet.tsx`).
  5. Jump (`/`, Ctrl or Cmd+K) searches with `lib/jump.ts`; recent items are kept
     as item keys only. Choosing a task selects it, brings its lane into view and
     opens the panel; **Show in Map** opens `/board?view=map&focus=<item>`.
  The Sequence view (`sequence/`) uses `lib/sequence.ts` for the steps and
  `sequence/geometry.ts` for the diagram's arrows; there is no graph library.
  The item panel has no Previous and Next buttons: they live in the chain bar and
  the Chain sheet.
- Accessibility of the Lanes board: lane tabs are a `tablist` whose tabs control
  their lanes (`aria-selected`, `aria-controls`); a lane is a region named like
  "Ready, 3 tasks" and each row's list like "Wedding, 2 tasks"; every card has an
  accessible name with its stage; sheets, Jump and the card menu trap focus, close
  on Escape and give focus back (`useModalFocus` reads the opener while rendering,
  so a field with `autoFocus` is not mistaken for it); the stage is always an icon
  and a word; touch targets are 44 px (`--hit`); `prefers-reduced-motion` removes
  transitions, the drag lift and smooth scrolling.
- Text on a label colour uses `textColourFor()` from `src/shared/colour.ts`.
- All UI text in South African English: colour, organise, cancelled,
  "Signed-in browsers", dates as 14 Oct 2026.

## Testing

```
npm run typecheck        # tsc -b over worker, app and node configs
npm test                 # vitest: worker project (workerd) + unit project (node)
npm run build            # vite build + wrangler deploy --dry-run
npm run test:e2e         # Playwright against wrangler dev (see e2e/README.md)
```

Worker tests call `freshDb()` from `test/helpers/db.ts` to get an empty,
migrated database. Test login phrases are set in `vitest.config.ts`; the
local-development ones are in `.dev.vars` (copy `.dev.vars.example`). Worker
tests serve the fixed files in `test/fixtures/client` as the app's static
assets (`miniflare.assets.directory`), so they do not depend on a build.

The Playwright smoke tests (`e2e/`, see `e2e/README.md`) start
`scripts/e2e-server.mjs`: a fresh local D1 in `.wrangler/e2e`, migrations
applied, then `wrangler dev` on port 8788, which builds the app first.
`e2e/email.spec.ts` posts raw messages to wrangler's local email simulator
(`POST /cdn-cgi/handler/email?from=…&to=…`), which delivers them to the
Worker's `email()` handler and answers 200 when the message was accepted and
400 when the Worker refused it.
