// /api/feedback: leave feedback as text or a voice note, list it, play the
// audio, change its status and export the new items as feedback.md. Feedback
// is kept apart from captures (see docs/architecture.md, "Feedback"): writes
// go through feedback/store.ts, not mutate().

import { Hono } from "hono";
import type { Context } from "hono";
import { z } from "zod";
import type { FeedbackListResponse, FeedbackResponse } from "../../shared/api";
import type { AppBindings } from "../env";
import { AppError, NotFoundError, ValidationError } from "../lib/errors";
import { jsonBody } from "../lib/http";
import { ulid } from "../lib/ulid";
import { renderFeedbackExport } from "../feedback/export";
import { feedbackKey } from "../feedback/storage";
import {
  createFeedback,
  listFeedback,
  listNewFeedback,
  loadFeedback,
  markInRepo,
  setFeedbackStatus,
} from "../feedback/store";
import { transcribeFeedback } from "../feedback/transcribe";
import { MAX_FILE_BYTES, MAX_TEXT, isAllowedMime, streamStoredAudio } from "./audio";
import { optionalJsonBody } from "./request";

/** A route such as /board or /list: one segment, never a query string or an item. */
const PAGE = /^\/[a-z0-9-]{0,40}$/;

const updateFeedback = z.strictObject({
  status: z.enum(["new", "in_repo", "done"]),
  handled_note: z.string().trim().max(500).nullable().optional(),
});

const exportBody = z.strictObject({ confirm: z.boolean().optional() });

function runInBackground(c: Context<AppBindings>, work: Promise<void>): void {
  if (c.executionCtx && typeof c.executionCtx.waitUntil === "function") c.executionCtx.waitUntil(work);
  else void work;
}

export const feedbackRouter = new Hono<AppBindings>()
  .post("/", async (c) => {
    const db = c.env.DB;
    const user = c.get("user");
    const cl = c.req.header("content-length");
    if (cl) {
      const n = Number(cl);
      if (Number.isFinite(n) && n > MAX_FILE_BYTES) {
        throw new AppError(413, "payload_too_large", "The file is too large (max 50 MB).");
      }
    }
    const form = await c.req.formData();
    const kind = form.get("kind");
    if (kind !== "text" && kind !== "voice") throw new ValidationError('kind must be "text" or "voice".');
    const page = form.get("page");
    if (typeof page !== "string" || !PAGE.test(page)) throw new ValidationError("page must be a route such as /board.");

    const id = ulid();

    if (kind === "text") {
      const raw = form.get("text");
      if (typeof raw !== "string") throw new ValidationError("text is required.");
      const text = raw.trim();
      if (text.length < 1 || text.length > MAX_TEXT) throw new ValidationError("text must be 1 to 20 000 characters.");
      const feedback = await createFeedback(db, { id, authorUserId: user.id, kind, text, audio: null, page });
      const body: FeedbackResponse = { feedback };
      return c.json(body, 201);
    }

    const file = form.get("file");
    if (!(file instanceof File)) throw new ValidationError("file is required.");
    if (file.size === 0) throw new ValidationError("file must not be empty.");
    const mime = file.type;
    if (!mime || !isAllowedMime(mime)) throw new ValidationError("Unsupported file type.");

    const key = feedbackKey(id, mime);
    await c.env.AUDIO.put(key, file, { httpMetadata: { contentType: mime } });
    try {
      const feedback = await createFeedback(db, {
        id,
        authorUserId: user.id,
        kind,
        text: null,
        audio: { key, mime, bytes: file.size },
        page,
      });
      runInBackground(c, transcribeFeedback(c.env, id));
      const body: FeedbackResponse = { feedback };
      return c.json(body, 201);
    } catch (err) {
      await c.env.AUDIO.delete(key);
      throw err;
    }
  })
  .get("/", async (c) => {
    const body: FeedbackListResponse = { feedback: await listFeedback(c.env.DB) };
    return c.json(body);
  })
  .post("/export", async (c) => {
    const { confirm } = await optionalJsonBody(c, exportBody);
    const items = await listNewFeedback(c.env.DB);
    const markdown = renderFeedbackExport(items);
    if (confirm === true) await markInRepo(c.env.DB, c.get("user").id, items.map((item) => item.id));
    return new Response(markdown, {
      status: 200,
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": 'attachment; filename="feedback.md"',
        "Cache-Control": "no-store",
      },
    });
  })
  .patch("/:id", async (c) => {
    const body = await jsonBody(c, updateFeedback);
    const feedback = await setFeedbackStatus(c.env.DB, c.get("user").id, c.req.param("id"), body.status, body.handled_note);
    const response: FeedbackResponse = { feedback };
    return c.json(response);
  })
  .get("/:id/audio", (c) => audio(c, false))
  .on("HEAD", "/:id/audio", (c) => audio(c, true));

async function audio(c: Context<AppBindings>, headOnly: boolean): Promise<Response> {
  const feedback = await loadFeedback(c.env.DB, c.req.param("id") ?? "");
  if (!feedback || feedback.audio_key === null) throw new NotFoundError("No audio for this feedback.");
  return streamStoredAudio(c, headOnly, feedback.audio_key, feedback.audio_mime, "No audio for this feedback.");
}
