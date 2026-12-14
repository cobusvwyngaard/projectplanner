# Shared Planner

A private project planner for a small group of people, on one Cloudflare
Worker (D1, R2 and a Durable Object for the Claude connector). SPEC.md says
what it does, docs/architecture.md where things live and DECISIONS.md why.
SETUP.md covers deploying, the login phrases and signing in.

## What it does

- **Board and List.** A shared canvas of notes and tasks, and a List view
  (Mine, Everyone, Unassigned, Overdue, This week, Done). Labels, due dates,
  assignees and archiving, with panels that work from the keyboard.
- **Projects.** Group tasks under a project (name, colour, optional
  description and due date). Filter the Board and the List by project, and
  group the List by project.
- **Dependencies.** Links between tasks carry a direction: an arrow shows
  which task waits for which, and a waiting task says so on its card and in
  the List.
- **Inbox and capture.** Record a voice note, type text or upload a file.
  Voice is transcribed with ElevenLabs. Captures wait in the Inbox until
  they are turned into items or dealt with.
- **Email.** Send an email to the planner's address and it lands in the
  Inbox with its attachments. Addresses saved against a person (Settings >
  People) are known senders; tasks from outside senders are marked as such.
- **Claude connections.** Each person can connect Claude (claude.ai) to the
  planner over MCP, and disconnect it again in Settings. Claude reads the
  board and the Inbox and adds items; everything it does is attributed to
  Claude, on behalf of that person.
- **Activity and revert.** Every change is an event with who made it. The
  Activity view filters by who, person, run and date, and a change, an item
  or a whole Claude run can be reverted.
- **Notifications.** Optional push notifications when someone else, or
  Claude, adds items or something arrives in the Inbox (Settings >
  Notifications; needs the VAPID keys of SETUP.md).
- **Feedback.** A Feedback button takes typed or spoken feedback, kept for
  the developers and exported from Settings.
- **Home-screen app.** Installs as an app on a phone or computer. On an
  iPhone or iPad use Share > Add to Home Screen; the home-screen app may
  need the phrase entered once, separately from Safari.
- **Keyboard shortcuts.** On the board: N new note, T new task, F fit the
  view, + and - zoom, 0 zoom to 100%, Esc clear the selection, and ? lists them all.
- **Look.** A pink colour scheme, in light and dark.

SPEC.md is the source of truth. The testing findings and what is still open
are in docs/testing-findings.md.

## Commands

```
npm ci
cp .dev.vars.example .dev.vars   # local phrases (placeholders)
npm run db:migrate:local         # apply the D1 migrations locally
npm run dev                      # builds the app (dist/client) and starts the local Worker
npm run build:client             # builds the app into dist/client
npm run typecheck                # tsc -b
npm test                         # vitest run (Worker and app tests)
npm run build                    # dry-run bundle of the Worker (wrangler deploy --dry-run)
npm run check                    # typecheck, tests and build
npm run test:e2e                 # Playwright smoke tests (e2e/README.md); uses scripts/e2e-server.mjs
npm run types                    # regenerate the Worker's binding types
npm run deploy                   # deploy (see SETUP.md first)
```
