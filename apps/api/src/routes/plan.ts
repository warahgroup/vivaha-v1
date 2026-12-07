import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { requireUser } from "../auth/middleware";
import { runBatch, type Db } from "../db/client";
import { planTasks, weddings } from "../db/schema";
import { readBody } from "../lib/body";
import { isRealDate, todayIST } from "../lib/dates";
import { fail } from "../lib/errors";
import { dueDateFor, PLAN_TEMPLATES } from "../lib/plan-templates";
import type { AppEnv } from "../types";
import { getOwnWedding } from "./wedding";

type Wedding = typeof weddings.$inferSelect;

/**
 * Make sure the checklist matches the wedding date: add missing tasks and move
 * due dates of tasks not yet done. Writes only what changed.
 */
export async function syncPlan(db: Db, wedding: Wedding) {
  if (!wedding.weddingDate) return;
  const today = todayIST();
  const existing = await db
    .select({ id: planTasks.id, templateKey: planTasks.templateKey, dueDate: planTasks.dueDate, doneAt: planTasks.doneAt, source: planTasks.source })
    .from(planTasks)
    .where(and(eq(planTasks.weddingId, wedding.id), sql`${planTasks.templateKey} IS NOT NULL`));
  const byKey = new Map(existing.map((t) => [t.templateKey!, t]));
  const ritualsOn = existing.some((t) => t.source === "ritual");

  const writes = [];
  for (const [i, t] of PLAN_TEMPLATES.entries()) {
    if (t.ritual && !ritualsOn) continue;
    const due = dueDateFor(wedding.weddingDate, t.daysBefore, today);
    const row = byKey.get(t.key);
    if (!row) {
      writes.push(
        db
          .insert(planTasks)
          .values({ weddingId: wedding.id, title: t.title, dueDate: due, source: t.ritual ? "ritual" : "auto", templateKey: t.key, sort: i })
          .onConflictDoNothing(),
      );
    } else if (!row.doneAt && row.dueDate !== due) {
      writes.push(db.update(planTasks).set({ dueDate: due }).where(eq(planTasks.id, row.id)));
    }
  }
  await runBatch(db, writes);
}

const taskBody = z.object({ title: z.string().trim().min(1).max(120), dueDate: z.string().nullable().optional() }).strict();

export const planRoutes = new Hono<AppEnv>()
  .use("*", requireUser())

  .get("/", async (c) => {
    const db = c.get("db");
    const wedding = await getOwnWedding(db, c.get("user")!.id);
    if (!wedding) return fail(c, 409, "no_wedding", "Start planning first.");
    await syncPlan(db, wedding);
    const rows = await db.select().from(planTasks).where(eq(planTasks.weddingId, wedding.id)).orderBy(asc(planTasks.dueDate), asc(planTasks.sort));
    const today = todayIST();
    return c.json({
      needsDate: !wedding.weddingDate,
      ritualsOn: rows.some((r) => r.source === "ritual"),
      tasks: rows.map((t) => ({
        id: t.id,
        title: t.title,
        dueDate: t.dueDate,
        done: t.doneAt !== null,
        overdue: !t.doneAt && t.dueDate !== null && t.dueDate < today,
        source: t.source,
        canDelete: t.source === "user",
      })),
    });
  })

  .post("/tasks", async (c) => {
    const body = await readBody(c, taskBody);
    if (!body) return fail(c, 400, "bad_request", "Please write a task of up to 120 characters.");
    if (body.dueDate && !isRealDate(body.dueDate)) return fail(c, 400, "bad_date", "Please pick a real date.");
    const db = c.get("db");
    const wedding = await getOwnWedding(db, c.get("user")!.id);
    if (!wedding) return fail(c, 409, "no_wedding", "Start planning first.");
    const [n] = await db.select({ n: sql<number>`count(*)` }).from(planTasks).where(eq(planTasks.weddingId, wedding.id));
    if ((n?.n ?? 0) >= 200) return fail(c, 409, "too_many", "Your plan already has 200 tasks.");
    const [t] = await db.insert(planTasks).values({ weddingId: wedding.id, title: body.title, dueDate: body.dueDate ?? null, source: "user", sort: 1000 }).returning();
    return c.json({ task: t }, 201);
  })

  .patch("/tasks/:id", async (c) => {
    const body = await readBody(c, z.object({ done: z.boolean().optional(), title: z.string().trim().min(1).max(120).optional() }).strict());
    if (!body) return fail(c, 400, "bad_request", "Send done or title.");
    const db = c.get("db");
    const wedding = await getOwnWedding(db, c.get("user")!.id);
    if (!wedding) return fail(c, 409, "no_wedding", "Start planning first.");
    const set: Partial<typeof planTasks.$inferInsert> = {};
    if (body.done !== undefined) set.doneAt = body.done ? new Date() : null;
    if (body.title) set.title = body.title;
    const done = await db
      .update(planTasks)
      .set(set)
      .where(and(eq(planTasks.id, c.req.param("id")), eq(planTasks.weddingId, wedding.id)))
      .returning({ id: planTasks.id });
    if (!done.length) return fail(c, 404, "not_found", "We could not find that task.");
    return c.json({ ok: true });
  })

  .delete("/tasks/:id", async (c) => {
    const db = c.get("db");
    const wedding = await getOwnWedding(db, c.get("user")!.id);
    if (!wedding) return fail(c, 409, "no_wedding", "Start planning first.");
    const gone = await db
      .delete(planTasks)
      .where(and(eq(planTasks.id, c.req.param("id")), eq(planTasks.weddingId, wedding.id), eq(planTasks.source, "user")))
      .returning({ id: planTasks.id });
    if (!gone.length) return fail(c, 400, "cannot_delete", "Only tasks you added can be deleted. You can tick the others as done.");
    return c.json({ ok: true });
  })

  /** Switch the Tamil ritual steps on or off. Ticked ritual tasks are kept. */
  .post("/rituals", async (c) => {
    const body = await readBody(c, z.object({ enabled: z.boolean() }).strict());
    if (!body) return fail(c, 400, "bad_request", "Send enabled true or false.");
    const db = c.get("db");
    const wedding = await getOwnWedding(db, c.get("user")!.id);
    if (!wedding) return fail(c, 409, "no_wedding", "Start planning first.");
    if (!body.enabled) {
      await db.delete(planTasks).where(and(eq(planTasks.weddingId, wedding.id), eq(planTasks.source, "ritual"), isNull(planTasks.doneAt)));
      return c.json({ ok: true });
    }
    if (!wedding.weddingDate) return fail(c, 409, "needs_date", "Add your wedding date first, then the ritual steps get their dates.");
    const today = todayIST();
    const rituals = PLAN_TEMPLATES.map((t, i) => ({ t, i })).filter(({ t }) => t.ritual);
    await runBatch(
      db,
      rituals.map(({ t, i }) =>
        db
          .insert(planTasks)
          .values({ weddingId: wedding.id, title: t.title, dueDate: dueDateFor(wedding.weddingDate!, t.daysBefore, today), source: "ritual", templateKey: t.key, sort: i })
          .onConflictDoNothing(),
      ),
    );
    return c.json({ ok: true });
  });

