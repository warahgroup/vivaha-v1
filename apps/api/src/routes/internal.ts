import { Hono } from "hono";
import { z } from "zod";
import { adminAlerts, jobRuns } from "../db/schema";
import { readBody } from "../lib/body";
import { fail } from "../lib/errors";
import type { AppEnv } from "../types";

/** Constant-time string compare, so the secret cannot be guessed byte by byte from timing. */
export function safeEqual(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

/** Called by the weekly GitHub backup job to report its result. */
export const internalRoutes = new Hono<AppEnv>().post("/backup", async (c) => {
  const secret = c.env.BACKUP_WEBHOOK_SECRET;
  const auth = c.req.header("authorization") ?? "";
  if (!secret || !safeEqual(auth, `Bearer ${secret}`)) return fail(c, 401, "unauthorised", "Unauthorised.");
  const body = await readBody(c, z.object({ status: z.enum(["ok", "failed"]), detail: z.string().max(500).optional() }).strict());
  if (!body) return fail(c, 400, "bad_request", "Send status ok or failed.");
  const db = c.get("db");
  const now = new Date();
  await db.batch([
    db.insert(jobRuns).values({ job: "backup", startedAt: now, finishedAt: now, status: body.status, detail: body.detail ?? null }),
    ...(body.status === "failed"
      ? [db.insert(adminAlerts).values({ type: "backup_failure", detail: `Weekly backup failed: ${body.detail ?? "see GitHub Actions"}` })]
      : []),
  ]);
  return c.json({ ok: true });
});
