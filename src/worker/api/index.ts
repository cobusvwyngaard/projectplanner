import { Hono } from "hono";
import type { AppBindings } from "../env";
import { jsonError } from "../lib/http";
import { capturesRouter } from "./captures";
import { claudeRouter } from "./claude";
import { eventsRouter, historyRouter } from "./events";
import { feedbackRouter } from "./feedback";
import { feedRouter } from "./feed";
import { labelsRouter } from "./labels";
import { linksRouter } from "./links";
import { lockRouter } from "./lock";
import { notesRouter } from "./notes";
import { projectsRouter } from "./projects";
import { pushRouter } from "./push";
import { runsRouter } from "./runs";
import { settingsRouter } from "./settings";
import { tasksRouter } from "./tasks";
import { userEmailsRouter, usersRouter } from "./users";
import { whatsNewRouter } from "./whats-new";

/**
 * Board API, mounted at /api behind the session check (src/worker/app.ts).
 * c.get("user") is the signed-in person; every write is theirs. Errors become
 * JSON error bodies here too, so the routes behave the same wherever the
 * router is mounted. /api/sessions lives in ./sessions.ts and
 * /api/claude-connections in ./claude.ts.
 */
export const apiRouter = new Hono<AppBindings>();

apiRouter.route("/", feedRouter);
apiRouter.route("/captures", capturesRouter);
apiRouter.route("/feedback", feedbackRouter);
apiRouter.route("/notes", notesRouter);
apiRouter.route("/tasks", tasksRouter);
apiRouter.route("/links", linksRouter);
apiRouter.route("/lock", lockRouter);
apiRouter.route("/labels", labelsRouter);
apiRouter.route("/projects", projectsRouter);
apiRouter.route("/push", pushRouter);
apiRouter.route("/whats-new", whatsNewRouter);
apiRouter.route("/users", usersRouter);
apiRouter.route("/user-emails", userEmailsRouter);
apiRouter.route("/settings", settingsRouter);
apiRouter.route("/events", eventsRouter);
apiRouter.route("/history", historyRouter);
apiRouter.route("/runs", runsRouter);
apiRouter.route("/claude-connections", claudeRouter);
apiRouter.onError(jsonError);
