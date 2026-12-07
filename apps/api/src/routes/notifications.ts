import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { requireUser } from "../auth/middleware";
import { notifications, pushSubscriptions } from "../db/schema";
import { readBody } from "../lib/body";
import { fail } from "../lib/errors";
import type { AppEnv } from "../types";

export const MAX_PUSH_PER_USER = 5;
/** Only real browser push services; the 5-minute job must never POST to an arbitrary URL. */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /^updates\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/, /^web\.push\.apple\.com$/, /\.push\.apple\.com$/];
export function isKnownPushService(endpoint: string) {
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && PUSH_HOSTS.some((re) => re.test(u.hostname));
  } catch {
    return false;
  }
}

export const notificationRoutes = new Hono<AppEnv>()
  .use("*", requireUser({ allowBlocked: true }))
  .get("/", async (c) => {
    const rows = await c
      .get("db")
      .select()
      .from(notifications)
      .where(eq(notifications.userId, c.get("user")!.id))
      .orderBy(desc(notifications.id))
      .limit(50);
    return c.json({
      notifications: rows.map((n) => ({ id: n.id, title: n.title, body: n.body, link: n.link, read: n.readAt !== null, createdAt: n.createdAt.toISOString() })),
    });
  })
  /** Mark some (ids) or all as read. */
  .post("/read", async (c) => {
    const b = await readBody(c, z.object({ ids: z.array(z.string().max(64)).max(100).optional() }).strict());
    if (!b) return fail(c, 400, "bad_request", "Send ids, or nothing to mark all.");
    const userId = c.get("user")!.id;
    await c
      .get("db")
      .update(notifications)
      .set({ readAt: new Date() })
      .where(and(eq(notifications.userId, userId), isNull(notifications.readAt), b.ids ? inArray(notifications.id, b.ids) : undefined));
    return c.json({ ok: true });
  })
  /** Save this browser's Web Push subscription (asked only when needed). */
  .post("/push", async (c) => {
    const b = await readBody(
      c,
      z.object({ endpoint: z.string().url().max(800).startsWith("https://"), keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }) }).strict(),
    );
    if (!b || !isKnownPushService(b.endpoint)) return fail(c, 400, "bad_request", "That push subscription is not valid.");
    const userId = c.get("user")!.id;
    const db = c.get("db");
    // Keep at most 5 devices per person: the oldest subscription makes room.
    const mine = await db
      .select({ endpoint: pushSubscriptions.endpoint })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, userId))
      .orderBy(pushSubscriptions.createdAt);
    const others = mine.filter((m) => m.endpoint !== b.endpoint);
    if (others.length >= MAX_PUSH_PER_USER) {
      await db.delete(pushSubscriptions).where(inArray(pushSubscriptions.endpoint, others.slice(0, others.length - MAX_PUSH_PER_USER + 1).map((m) => m.endpoint)));
    }
    await db
      .insert(pushSubscriptions)
      .values({ userId, endpoint: b.endpoint, p256dh: b.keys.p256dh, auth: b.keys.auth })
      .onConflictDoUpdate({ target: pushSubscriptions.endpoint, set: { userId, p256dh: b.keys.p256dh, auth: b.keys.auth } });
    return c.json({ ok: true }, 201);
  })
  .delete("/push", async (c) => {
    const b = await readBody(c, z.object({ endpoint: z.string().max(800) }).strict());
    if (!b) return fail(c, 400, "bad_request", "Send the endpoint to remove.");
    await c.get("db").delete(pushSubscriptions).where(and(eq(pushSubscriptions.endpoint, b.endpoint), eq(pushSubscriptions.userId, c.get("user")!.id)));
    return c.json({ ok: true });
  });
