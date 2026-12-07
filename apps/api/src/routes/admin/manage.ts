import { and, getTableColumns, count, desc, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { ulid } from "ulidx";
import { z } from "zod";
import { checkFact, USER_ROLES } from "@vivaha/shared";
import { adminAlerts, adminNotes, aiNotes, auditLog, memoryFactChanges, memoryFacts, users, weddings } from "../../db/schema";
import { runBatch } from "../../db/client";
import { auditQuery } from "../../lib/audit";
import { readBody } from "../../lib/body";
import { fail } from "../../lib/errors";
import { factWriteQueries } from "../../memory/store";
import type { AppEnv } from "../../types";

const noteText = z.string().trim().min(1).max(1000);

export const adminManageRoutes = new Hono<AppEnv>()
  // ---------------- Inbox ----------------
  .get("/inbox", async (c) => {
    const db = c.get("db");
    const status = c.req.query("status") === "done" ? "done" : "open";
    const [items, byType] = await Promise.all([
      db
        .select({ ...getTableColumns(adminAlerts), userId: weddings.ownerUserId })
        .from(adminAlerts)
        .leftJoin(weddings, eq(weddings.id, adminAlerts.weddingId))
        .where(eq(adminAlerts.status, status)).orderBy(status === "open" ? adminAlerts.id : desc(adminAlerts.id)).limit(100),
      db.select({ type: adminAlerts.type, n: count() }).from(adminAlerts).where(eq(adminAlerts.status, "open")).groupBy(adminAlerts.type),
    ]);
    return c.json({ items, openCount: byType.reduce((a, b) => a + b.n, 0), openByType: Object.fromEntries(byType.map((b) => [b.type, b.n])) });
  })

  .post("/inbox/:id/done", async (c) => {
    const db = c.get("db");
    const admin = c.get("user")!;
    const done = await db
      .update(adminAlerts)
      .set({ status: "done", doneAt: new Date(), doneBy: admin.id })
      .where(and(eq(adminAlerts.id, c.req.param("id")), eq(adminAlerts.status, "open")))
      .returning({ id: adminAlerts.id });
    return c.json({ done: done.length === 1 });
  })

  // ---------------- Memory facts ----------------
  /** Correct a fact's value, or block / unblock it. The AI can never overwrite an admin change. */
  .patch("/facts/:factId", async (c) => {
    const body = await readBody(
      c,
      z.object({ value: z.unknown().optional(), status: z.enum(["active", "blocked"]).optional(), reason: z.string().max(300).optional() }).strict(),
    );
    if (!body || (body.value === undefined && !body.status)) return fail(c, 400, "bad_request", "Send a new value or a status.");
    const db = c.get("db");
    const admin = c.get("user")!;
    const fact = await db.query.memoryFacts.findFirst({ where: eq(memoryFacts.id, c.req.param("factId")) });
    if (!fact) return fail(c, 404, "not_found", "No such fact.");

    const after: Record<string, unknown> = {};
    let valueJson = fact.valueJson;
    if (body.value !== undefined) {
      const check = checkFact(fact.scope, fact.key, body.value);
      if (!check.ok) return fail(c, 400, "bad_value", check.reason);
      valueJson = JSON.stringify(check.value);
      after.value = check.value;
    }
    const status = body.status ?? fact.status;
    if (body.status) after.status = body.status;

    await db.batch([
      db
        .update(memoryFacts)
        .set({ valueJson, status, setBy: "admin", version: sql`${memoryFacts.version} + 1` })
        .where(eq(memoryFacts.id, fact.id)),
      db.insert(memoryFactChanges).values({
        factId: fact.id,
        weddingId: fact.weddingId,
        oldValueJson: fact.valueJson,
        newValueJson: valueJson,
        oldStatus: fact.status,
        newStatus: status,
        actorType: "admin",
        actorId: admin.id,
        reason: body.reason ?? null,
      }),
      auditQuery(db, {
        actorId: admin.id,
        action: "fact_edit",
        entity: "memory_fact",
        entityId: fact.id,
        before: { value: JSON.parse(fact.valueJson), status: fact.status },
        after,
      }),
    ]);
    return c.json({ ok: true });
  })

  /** Add a fact by hand (e.g. after reading a chat where extraction failed). */
  .post("/weddings/:weddingId/facts", async (c) => {
    const body = await readBody(c, z.object({ scope: z.string(), key: z.string(), value: z.unknown() }).strict());
    if (!body) return fail(c, 400, "bad_request", "Send scope, key and value.");
    const check = checkFact(body.scope, body.key, body.value);
    if (!check.ok) return fail(c, 400, "bad_value", check.reason);
    const db = c.get("db");
    const admin = c.get("user")!;
    const weddingId = c.req.param("weddingId");
    if (!(await db.query.weddings.findFirst({ where: eq(weddings.id, weddingId) }))) return fail(c, 404, "not_found", "No such wedding.");
    const q = factWriteQueries(db, weddingId, [{ scope: body.scope, key: body.key, value: check.value }], { type: "admin", id: admin.id });
    await runBatch(db, [
      ...q,
      auditQuery(db, { actorId: admin.id, action: "fact_set", entity: "wedding", entityId: weddingId, after: { scope: body.scope, key: body.key, value: check.value } }),
    ]);
    return c.json({ ok: true }, 201);
  })

  /** History of one fact: every value it had, who set it, and from which message. */
  .get("/facts/:factId/history", async (c) => {
    const rows = await c
      .get("db")
      .select()
      .from(memoryFactChanges)
      .where(eq(memoryFactChanges.factId, c.req.param("factId")))
      .orderBy(desc(memoryFactChanges.id));
    return c.json({ changes: rows });
  })

  // ---------------- Notes ----------------
  /** Advice to the AI for this family, e.g. "wants short answers". */
  .post("/weddings/:weddingId/ai-notes", async (c) => {
    const body = await readBody(c, z.object({ text: noteText }).strict());
    if (!body) return fail(c, 400, "bad_request", "Write a note of 1 to 1000 characters.");
    const db = c.get("db");
    const admin = c.get("user")!;
    const weddingId = c.req.param("weddingId");
    if (!(await db.query.weddings.findFirst({ where: eq(weddings.id, weddingId) }))) return fail(c, 404, "not_found", "No such wedding.");
    const [note] = await db.batch([
      db.insert(aiNotes).values({ weddingId, text: body.text, authorId: admin.id }).returning(),
      auditQuery(db, { actorId: admin.id, action: "ai_note_add", entity: "wedding", entityId: weddingId, after: { text: body.text } }),
    ]);
    return c.json({ note: note[0] }, 201);
  })

  .patch("/ai-notes/:id", async (c) => {
    const body = await readBody(c, z.object({ text: noteText.optional(), active: z.boolean().optional() }).strict());
    if (!body) return fail(c, 400, "bad_request", "Send text or active.");
    const db = c.get("db");
    const admin = c.get("user")!;
    const note = await db.query.aiNotes.findFirst({ where: eq(aiNotes.id, c.req.param("id")) });
    if (!note) return fail(c, 404, "not_found", "No such note.");
    await db.batch([
      db.update(aiNotes).set(body).where(eq(aiNotes.id, note.id)),
      auditQuery(db, { actorId: admin.id, action: "ai_note_edit", entity: "ai_note", entityId: note.id, before: { text: note.text, active: note.active }, after: body }),
    ]);
    return c.json({ ok: true });
  })

  /** Internal staff note. Never shown to the user or the AI. */
  .post("/weddings/:weddingId/notes", async (c) => {
    const body = await readBody(c, z.object({ text: noteText }).strict());
    if (!body) return fail(c, 400, "bad_request", "Write a note of 1 to 1000 characters.");
    const db = c.get("db");
    const admin = c.get("user")!;
    const weddingId = c.req.param("weddingId");
    if (!(await db.query.weddings.findFirst({ where: eq(weddings.id, weddingId) }))) return fail(c, 404, "not_found", "No such wedding.");
    const [note] = await db.batch([
      db.insert(adminNotes).values({ weddingId, text: body.text, authorId: admin.id }).returning(),
      auditQuery(db, { actorId: admin.id, action: "note_add", entity: "wedding", entityId: weddingId, after: { text: body.text } }),
    ]);
    return c.json({ note: note[0] }, 201);
  })

  // ---------------- Users ----------------
  /** Block: the AI stops answering this user. Unblock reverses it and clears any pause. */
  .post("/users/:userId/block", async (c) => {
    const body = await readBody(c, z.object({ reason: z.string().trim().min(1).max(300) }).strict());
    if (!body) return fail(c, 400, "bad_request", "Please give a reason for blocking.");
    const db = c.get("db");
    const admin = c.get("user")!;
    const target = await db.query.users.findFirst({ where: eq(users.id, c.req.param("userId")) });
    if (!target) return fail(c, 404, "not_found", "No such user.");
    if (target.id === admin.id) return fail(c, 400, "self", "You cannot block yourself.");
    if (target.role === "admin") return fail(c, 400, "admin", "Remove the admin role before blocking.");
    await db.batch([
      db.update(users).set({ status: "blocked", blockedReason: body.reason }).where(eq(users.id, target.id)),
      auditQuery(db, { actorId: admin.id, action: "user_block", entity: "user", entityId: target.id, before: { status: target.status }, after: { status: "blocked", reason: body.reason } }),
    ]);
    return c.json({ ok: true });
  })

  .post("/users/:userId/unblock", async (c) => {
    const db = c.get("db");
    const admin = c.get("user")!;
    const target = await db.query.users.findFirst({ where: eq(users.id, c.req.param("userId")) });
    if (!target) return fail(c, 404, "not_found", "No such user.");
    await db.batch([
      db.update(users).set({ status: "active", blockedReason: null, chatPausedUntil: null }).where(eq(users.id, target.id)),
      auditQuery(db, { actorId: admin.id, action: "user_unblock", entity: "user", entityId: target.id, before: { status: target.status }, after: { status: "active" } }),
    ]);
    return c.json({ ok: true });
  })

  /** Make someone admin, or take it away. The last admin cannot be removed. */
  .patch("/users/:userId/role", async (c) => {
    const body = await readBody(c, z.object({ role: z.enum(USER_ROLES) }).strict());
    if (!body) return fail(c, 400, "bad_request", "Role must be user or admin.");
    const db = c.get("db");
    const admin = c.get("user")!;
    const target = await db.query.users.findFirst({ where: eq(users.id, c.req.param("userId")) });
    if (!target) return fail(c, 404, "not_found", "No such user.");
    if (target.role === body.role) return c.json({ ok: true, changed: false });
    // Conditional update: demoting only lands while another active admin remains.
    // The audit row is written in the same batch, and only if the role really changed.
    const [updated] = await db.batch([
      db
        .update(users)
        .set({ role: body.role })
        .where(
          and(
            eq(users.id, target.id),
            body.role === "user"
              ? sql`(SELECT count(*) FROM users WHERE role = 'admin' AND status = 'active' AND id <> ${target.id}) > 0`
              : sql`status = 'active'`,
          ),
        )
        .returning({ id: users.id }),
      db.insert(auditLog).select((qb) =>
        qb
          .select({
            id: sql<string>`${ulid()}`.as("id"),
            actorId: sql<string>`${admin.id}`.as("actor_id"),
            action: sql<string>`'role_change'`.as("action"),
            entity: sql<string>`'user'`.as("entity"),
            entityId: users.id,
            beforeJson: sql<string>`${JSON.stringify({ role: target.role })}`.as("before_json"),
            afterJson: sql<string>`${JSON.stringify({ role: body.role })}`.as("after_json"),
            createdAt: sql<Date>`(cast(unixepoch('subsec') * 1000 as integer))`.as("created_at"),
          })
          .from(users)
          .where(and(eq(users.id, target.id), eq(users.role, body.role))),
      ),
    ]);
    if (!updated.length) return fail(c, 400, "last_admin", "Vivaha needs at least one admin.");
    return c.json({ ok: true, changed: true });
  })

  /** Delete a user's data now (after a delete request, or on staff decision). Cannot be undone. */
  .post("/users/:userId/delete", async (c) => {
    const body = await readBody(c, z.object({ confirmEmail: z.string() }).strict());
    const db = c.get("db");
    const admin = c.get("user")!;
    const target = await db.query.users.findFirst({ where: eq(users.id, c.req.param("userId")) });
    if (!target) return fail(c, 404, "not_found", "No such user.");
    if (!body || body.confirmEmail.trim().toLowerCase() !== target.email.toLowerCase()) {
      return fail(c, 400, "confirm_needed", "Type the user's email to confirm. This cannot be undone.");
    }
    if (target.role === "admin") return fail(c, 400, "admin", "Remove the admin role first.");
    await db.batch([
      db.delete(users).where(eq(users.id, target.id)),
      // The audit row keeps only the id: no personal data survives the deletion.
      auditQuery(db, { actorId: admin.id, action: "user_delete", entity: "user", entityId: target.id }),
    ]);
    return c.json({ ok: true });
  })

  /** Archive after the wedding (chat history kept read-only for review), or restore. */
  .post("/weddings/:weddingId/archive", async (c) => {
    const body = await readBody(c, z.object({ archived: z.boolean() }).strict());
    if (!body) return fail(c, 400, "bad_request", "Send archived true or false.");
    const db = c.get("db");
    const admin = c.get("user")!;
    const w = await db.query.weddings.findFirst({ where: eq(weddings.id, c.req.param("weddingId")) });
    if (!w) return fail(c, 404, "not_found", "No such wedding.");
    await db.batch([
      db.update(weddings).set({ archivedAt: body.archived ? new Date() : null, shareToken: body.archived ? null : w.shareToken }).where(eq(weddings.id, w.id)),
      auditQuery(db, { actorId: admin.id, action: body.archived ? "wedding_archive" : "wedding_restore", entity: "wedding", entityId: w.id }),
    ]);
    return c.json({ ok: true });
  })

  // ---------------- Audit ----------------
  .get("/audit", async (c) => {
    const entity = c.req.query("entity");
    const entityId = c.req.query("entityId");
    const rows = await c
      .get("db")
      .select()
      .from(auditLog)
      .where(and(entity ? eq(auditLog.entity, entity) : sql`1 = 1`, entityId ? eq(auditLog.entityId, entityId) : sql`1 = 1`))
      .orderBy(desc(auditLog.id))
      .limit(200);
    return c.json({ entries: rows });
  });
