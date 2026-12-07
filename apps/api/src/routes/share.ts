import { asc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { requireUser } from "../auth/middleware";
import { planTasks, weddings } from "../db/schema";
import { readBody } from "../lib/body";
import { daysUntil } from "../lib/dates";
import { fail } from "../lib/errors";
import type { AppEnv } from "../types";
import { getOwnWedding } from "./wedding";

/** 128-bit random token, URL-safe. Unguessable, so the link itself is the key. */
function newToken(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export const shareRoutes = new Hono<AppEnv>()
  /** Owner: turn the family link on (new link each time) or off. */
  .post("/", requireUser(), async (c) => {
    const b = await readBody(c, z.object({ enabled: z.boolean() }).strict());
    if (!b) return fail(c, 400, "bad_request", "Send enabled true or false.");
    const db = c.get("db");
    const wedding = await getOwnWedding(db, c.get("user")!.id);
    if (!wedding) return fail(c, 409, "no_wedding", "Start planning first.");
    const token = b.enabled ? newToken() : null;
    await db.update(weddings).set({ shareToken: token }).where(eq(weddings.id, wedding.id));
    return c.json({ enabled: b.enabled, path: token ? `/family/${token}` : null });
  })

  /** Public, read-only family page: names, countdown and the plan. Nothing else. */
  .get("/:token", async (c) => {
    const token = c.req.param("token");
    if (!/^[A-Za-z0-9_-]{20,30}$/.test(token)) return fail(c, 404, "not_found", "This link is not active.");
    const db = c.get("db");
    const wedding = await db.query.weddings.findFirst({ where: eq(weddings.shareToken, token) });
    if (!wedding || wedding.archivedAt) return fail(c, 404, "not_found", "This link is not active.");
    const tasks = await db
      .select({ title: planTasks.title, dueDate: planTasks.dueDate, doneAt: planTasks.doneAt })
      .from(planTasks)
      .where(eq(planTasks.weddingId, wedding.id))
      .orderBy(asc(planTasks.dueDate));
    c.header("Cache-Control", "private, max-age=60");
    c.header("X-Robots-Tag", "noindex");
    return c.json({
      brideName: wedding.brideName,
      groomName: wedding.groomName,
      weddingDate: wedding.weddingDate,
      daysLeft: daysUntil(wedding.weddingDate),
      plan: tasks.map((t) => ({ title: t.title, dueDate: t.dueDate, done: t.doneAt !== null })),
    });
  });
