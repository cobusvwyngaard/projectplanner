// /api/whats-new: the newest "What's new" entry this person has seen. It is
// remembered per person on the server (src/worker/whats-new/seen.ts).

import { Hono } from "hono";
import { z } from "zod";
import type { WhatsNewSeenResponse } from "../../shared/api";
import type { AppBindings } from "../env";
import { ValidationError } from "../lib/errors";
import { jsonBody } from "../lib/http";
import { getSeenId, isEntryId, markSeen } from "../whats-new/seen";

const seenBody = z.strictObject({ seen_id: z.string().min(1).max(100) });

export const whatsNewRouter = new Hono<AppBindings>()
  .get("/", async (c) => {
    const body: WhatsNewSeenResponse = { seen_id: await getSeenId(c.env.DB, c.get("user").id) };
    return c.json(body);
  })
  .put("/", async (c) => {
    const { seen_id } = await jsonBody(c, seenBody);
    if (!isEntryId(seen_id)) throw new ValidationError("seen_id: that is not a What's new entry.");
    const body: WhatsNewSeenResponse = { seen_id: await markSeen(c.env.DB, c.get("user").id, seen_id) };
    return c.json(body);
  });
