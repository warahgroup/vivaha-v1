import { buildPushPayload, type PushSubscription, type VapidKeys } from "@block65/webcrypto-web-push";
import { and, desc, eq, gt, inArray, isNull } from "drizzle-orm";
import type { Db } from "../db/client";
import { adminAlerts, notifications, pushSubscriptions, users } from "../db/schema";
import type { Env } from "../env";

/** Upper bound per run: Web Push crypto costs CPU, and the free plan allows 10 ms per invocation. */
export const MAX_PUSHES_PER_RUN = 20;

function vapid(env: Env): VapidKeys | null {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY || !env.VAPID_SUBJECT) return null;
  return { subject: env.VAPID_SUBJECT, publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY };
}

type Sender = (sub: PushSubscription, data: string) => Promise<number>;

/** Real sender. Tests swap it out. */
let sender: Sender | null = null;
export function setPushSenderForTests(s: Sender | null) {
  sender = s;
}

async function send(env: Env, keys: VapidKeys, sub: PushSubscription, data: string): Promise<number> {
  if (sender) return sender(sub, data);
  const payload = await buildPushPayload({ data, options: { ttl: 24 * 3600, urgency: "normal" } }, sub, keys);
  const res = await fetch(sub.endpoint, payload);
  return res.status;
}

/**
 * Send pushes for new user notifications and new admin alerts, then mark them
 * as pushed whatever happened, so a broken subscription never causes a loop.
 * Expired subscriptions (404/410) are removed.
 */
export async function sendPendingPushes(env: Env, db: Db) {
  const keys = vapid(env);
  if (!keys && !sender) return { skipped: "no VAPID keys" };
  const since = new Date(Date.now() - 24 * 3_600_000);
  let sent = 0;
  let removed = 0;

  const deliver = async (userId: string, data: string) => {
    const subs = await db.select().from(pushSubscriptions).where(eq(pushSubscriptions.userId, userId));
    for (const s of subs) {
      if (sent >= MAX_PUSHES_PER_RUN) return;
      const sub: PushSubscription = { endpoint: s.endpoint, expirationTime: null, keys: { p256dh: s.p256dh, auth: s.auth } };
      const status = await send(env, keys!, sub, data).catch(() => 0);
      sent++;
      if (status === 404 || status === 410) {
        await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, s.id));
        removed++;
      }
    }
  };

  // 1) Users: one push per user with the newest notification title.
  const pending = await db
    .select({ id: notifications.id, userId: notifications.userId, title: notifications.title, body: notifications.body, link: notifications.link })
    .from(notifications)
    .where(and(isNull(notifications.pushedAt), gt(notifications.createdAt, since)))
    .orderBy(desc(notifications.id))
    .limit(100);
  const perUser = new Map<string, (typeof pending)[number]>();
  for (const n of pending) if (!perUser.has(n.userId)) perUser.set(n.userId, n);
  for (const n of perUser.values()) {
    await deliver(n.userId, JSON.stringify({ title: n.title, body: n.body ?? "", link: n.link ?? "/" }));
  }
  if (pending.length) {
    await db.update(notifications).set({ pushedAt: new Date() }).where(inArray(notifications.id, pending.map((p) => p.id)));
  }

  // 2) Admins: one summary push about new Inbox items.
  const alerts = await db.select({ id: adminAlerts.id }).from(adminAlerts).where(and(isNull(adminAlerts.pushedAt), eq(adminAlerts.status, "open"))).limit(100);
  if (alerts.length) {
    const admins = await db.select({ id: users.id }).from(users).where(and(eq(users.role, "admin"), eq(users.status, "active")));
    const text = JSON.stringify({ title: "Vivaha Inbox", body: `${alerts.length} new item${alerts.length > 1 ? "s" : ""} need attention`, link: "/admin" });
    for (const a of admins) await deliver(a.id, text);
    await db.update(adminAlerts).set({ pushedAt: new Date() }).where(inArray(adminAlerts.id, alerts.map((a) => a.id)));
  }
  return { notifications: pending.length, alerts: alerts.length, sent, removed };
}
