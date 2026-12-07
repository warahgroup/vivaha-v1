import { and, desc, eq, isNull, lte, sql } from "drizzle-orm";
import { Hono } from "hono";
import { PROGRESS_STATUSES, SERVICE_STATUS_LABELS } from "@vivaha/shared";
import { chats, notifications, planTasks, services } from "../db/schema";
import { daysUntil, todayIST } from "../lib/dates";
import type { AppEnv } from "../types";
import { syncPlan } from "./plan";
import { getOwnWedding, publicWedding, serviceStatuses } from "./wedding";

const WEDDING_WEEK_DAYS = 7;

/**
 * The home screen. Works for guests too (try before login): they get the list
 * of services and a prompt to start, and no personal data.
 */
export const dashboardRoutes = new Hono<AppEnv>().get("/", async (c) => {
  const db = c.get("db");
  const user = c.get("user");

  const wedding = user && user.status === "active" ? await getOwnWedding(db, user.id) : undefined;

  if (!wedding) {
    const list = await db
      .select({ slug: services.slug, name: services.name })
      .from(services)
      .where(eq(services.active, true))
      .orderBy(services.sort);
    return c.json({
      loggedIn: Boolean(user),
      hasWedding: false,
      nextStep: user ? "start_planning" : "login_to_chat",
      services: list.map((s) => ({ ...s, status: "not_started", ...SERVICE_STATUS_LABELS.not_started })),
    });
  }

  const today = todayIST();
  await syncPlan(db, wedding);
  const [svc, recentChats, tasks, unread] = await Promise.all([
    serviceStatuses(db, wedding.id),
    db
      .select({ id: chats.id, chatKey: chats.chatKey, kind: chats.kind, lastMessageAt: chats.lastMessageAt })
      .from(chats)
      .where(and(eq(chats.weddingId, wedding.id), sql`${chats.lastMessageAt} IS NOT NULL`))
      .orderBy(desc(chats.lastMessageAt))
      .limit(3),
    db
      .select({ id: planTasks.id, title: planTasks.title, dueDate: planTasks.dueDate })
      .from(planTasks)
      .where(and(eq(planTasks.weddingId, wedding.id), isNull(planTasks.doneAt), lte(planTasks.dueDate, today)))
      .orderBy(planTasks.dueDate)
      .limit(5),
    db
      .select({ n: sql<number>`count(*)` })
      .from(notifications)
      .where(and(eq(notifications.userId, user!.id), isNull(notifications.readAt))),
  ]);

  const done = svc.filter((s) => PROGRESS_STATUSES.includes(s.status)).length;
  const daysLeft = daysUntil(wedding.weddingDate);

  return c.json({
    loggedIn: true,
    hasWedding: true,
    wedding: publicWedding(wedding),
    countdown: {
      date: wedding.weddingDate,
      /** Null when no date, or only the month is known. */
      daysLeft,
      monthOnly: wedding.weddingDate?.length === 7,
    },
    weddingWeek: daysLeft !== null && daysLeft >= 0 && daysLeft <= WEDDING_WEEK_DAYS,
    progress: { done, total: svc.length },
    services: svc,
    recentChats: recentChats.map((r) => ({ ...r, lastMessageAt: r.lastMessageAt?.toISOString() ?? null })),
    todayTasks: tasks,
    unreadNotifications: unread[0]?.n ?? 0,
  });
});
