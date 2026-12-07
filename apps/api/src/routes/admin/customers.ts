import { auditQuery } from "../../lib/audit";
import { and, desc, eq, like, lt, or, sql } from "drizzle-orm";
import { Hono } from "hono";
import { PROGRESS_STATUSES, SERVICE_STATUS_LABELS } from "@vivaha/shared";
import type { Db } from "../../db/client";
import { adminNotes, aiNotes, chats, memoryFacts, messages, services, users, weddingServices, weddings } from "../../db/schema";
import { daysUntil } from "../../lib/dates";
import { fail } from "../../lib/errors";
import type { AppEnv } from "../../types";

async function weddingDetail(db: Db, weddingId: string) {
  const [svc, chatRows, facts, notesForAi, staffNotes] = await Promise.all([
    db
      .select({ slug: services.slug, name: services.name, status: weddingServices.status })
      .from(weddingServices)
      .innerJoin(services, eq(services.id, weddingServices.serviceId))
      .where(eq(weddingServices.weddingId, weddingId))
      .orderBy(services.sort),
    db
      .select({
        id: chats.id,
        chatKey: chats.chatKey,
        lastMessageAt: chats.lastMessageAt,
        summaryText: chats.summaryText,
        messageCount: sql<number>`(SELECT count(*) FROM messages m WHERE m.chat_id = "chats"."id")`,
      })
      .from(chats)
      .where(eq(chats.weddingId, weddingId)),
    db.select().from(memoryFacts).where(eq(memoryFacts.weddingId, weddingId)).orderBy(memoryFacts.scope, memoryFacts.key),
    db.select().from(aiNotes).where(eq(aiNotes.weddingId, weddingId)).orderBy(desc(aiNotes.id)),
    db.select().from(adminNotes).where(eq(adminNotes.weddingId, weddingId)).orderBy(desc(adminNotes.id)),
  ]);
  return {
    services: svc.map((s) => ({ ...s, label: SERVICE_STATUS_LABELS[s.status].label })),
    chats: chatRows,
    facts: facts.map((f) => ({ ...f, value: JSON.parse(f.valueJson) as unknown })),
    aiNotes: notesForAi,
    notes: staffNotes,
  };
}

export const adminCustomerRoutes = new Hono<AppEnv>()
  /** Customer list. Search by name, email, phone or wedding date. Newest first, 50 a page. */
  .get("/customers", async (c) => {
    const db = c.get("db");
    const q = (c.req.query("q") ?? "").trim().slice(0, 80);
    const before = c.req.query("before");
    const pattern = `%${q.replace(/[%_]/g, "")}%`;
    const rows = await db
      .select({
        userId: users.id,
        name: users.name,
        email: users.email,
        phone: users.phone,
        status: users.status,
        role: users.role,
        lastActiveAt: users.lastActiveAt,
        leadQualityScore: users.leadQualityScore,
        weddingId: weddings.id,
        weddingDate: weddings.weddingDate,
        confirmed: sql<number>`(SELECT count(*) FROM wedding_services ws WHERE ws.wedding_id = ${weddings.id} AND ws.status IN ${PROGRESS_STATUSES})`,
      })
      .from(users)
      .leftJoin(weddings, eq(weddings.ownerUserId, users.id))
      .where(
        and(
          q ? or(like(users.name, pattern), like(users.email, pattern), like(users.phone, pattern), like(weddings.weddingDate, pattern)) : sql`1 = 1`,
          before ? lt(users.createdAt, new Date(Number(before))) : sql`1 = 1`,
        ),
      )
      .orderBy(desc(users.createdAt))
      .limit(50);
    return c.json({
      customers: rows.map((r) => ({ ...r, daysLeft: daysUntil(r.weddingDate ?? null), lastActiveAt: r.lastActiveAt?.toISOString() ?? null })),
    });
  })

  /** One customer: account, wedding, statuses, chats, memory, notes. */
  .get("/customers/:userId", async (c) => {
    const db = c.get("db");
    const user = await db.query.users.findFirst({ where: eq(users.id, c.req.param("userId")) });
    if (!user) return fail(c, 404, "not_found", "No such customer.");
    const wedding = await db.query.weddings.findFirst({ where: eq(weddings.ownerUserId, user.id) });
    return c.json({
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone,
        role: user.role,
        status: user.status,
        blockedReason: user.blockedReason,
        chatPausedUntil: user.chatPausedUntil?.toISOString() ?? null,
        consentAt: user.consentAt?.toISOString() ?? null,
        leadQualityScore: user.leadQualityScore,
        createdAt: user.createdAt.toISOString(),
      },
      wedding: wedding ?? null,
      ...(wedding ? await weddingDetail(db, wedding.id) : {}),
    });
  })

  /** A full chat, every message, as stored. Oldest first, 100 a page; `after` = last id seen. */
  .get("/chats/:chatId/messages", async (c) => {
    const db = c.get("db");
    const after = c.req.query("after");
    // Reading a family's private chat is logged (first page only, so paging does not flood the log).
    if (!after) {
      await auditQuery(db, { actorId: c.get("user")!.id, action: "chat_read", entity: "chat", entityId: c.req.param("chatId") });
    }
    const rows = await db
      .select()
      .from(messages)
      .where(and(eq(messages.chatId, c.req.param("chatId")), after ? sql`${messages.id} > ${after}` : sql`1 = 1`))
      .orderBy(messages.id)
      .limit(101);
    return c.json({ messages: rows.slice(0, 100), hasMore: rows.length > 100 });
  });
