// /api/lock: the app lock (docs/architecture.md "App lock"). The code is the
// secret APP_LOCK_CODE; without a valid one the lock is off. Wrong codes are
// throttled per person (src/worker/lock/attempts.ts). Nothing here ever
// returns or logs the code, a guess or a person's name.

import { Hono } from "hono";
import { z } from "zod";
import type { ApiErrorBody, LockStatusResponse, UnlockResponse } from "../../shared/api";
import type { AppBindings } from "../env";
import { ValidationError } from "../lib/errors";
import { jsonBody } from "../lib/http";
import { beginAttempt, codeMatches, lockEnabled, recordSuccess } from "../lock/attempts";

const unlockBody = z.strictObject({ code: z.string().max(64) });

export const lockRouter = new Hono<AppBindings>()
  .get("/", (c) => {
    const body: LockStatusResponse = { enabled: lockEnabled(c.env.APP_LOCK_CODE) };
    return c.json(body);
  })
  .post("/unlock", async (c) => {
    const { code } = await jsonBody(c, unlockBody);
    const secret = c.env.APP_LOCK_CODE;
    if (!lockEnabled(secret)) {
      const body: UnlockResponse = { ok: true };
      return c.json(body);
    }
    const userId = c.get("user").id;
    const attempt = await beginAttempt(c.env.DB, userId);
    if (!attempt.allowed) {
      console.warn("App lock: an unlock attempt was throttled");
      const body: ApiErrorBody = {
        error: {
          code: "too_many_attempts",
          message: `Too many tries. Wait ${attempt.wait} seconds.`,
          details: { retry_after_seconds: attempt.wait },
        },
      };
      return c.json(body, 429, { "Retry-After": String(attempt.wait) });
    }
    if (!(await codeMatches(secret, code))) {
      console.warn("App lock: an unlock failed");
      throw new ValidationError("That code is not right.");
    }
    await recordSuccess(c.env.DB, userId);
    const body: UnlockResponse = { ok: true };
    return c.json(body);
  });
