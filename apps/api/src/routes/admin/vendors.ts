import { and, asc, desc, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { LEAD_STATUSES, MEETING_STATUSES, VENDOR_PARTNER_STATUSES, MEETING_STATUS_FOR_USER, SERVICE_SLUG_RE, LEAD_STATUS_FOR_USER } from "@vivaha/shared";
import { aiNotes, leads, meetings, messages, notifications, quotes, services, users, vendors, weddingServices, weddings } from "../../db/schema";
import { auditQuery } from "../../lib/audit";
import { readBody } from "../../lib/body";
import { fail } from "../../lib/errors";
import type { AppEnv } from "../../types";

const vendorFields = z
  .object({
    serviceId: z.string().min(1),
    name: z.string().trim().min(1).max(120),
    area: z.string().trim().max(120).nullable().optional(),
    about: z.string().trim().max(500).nullable().optional(),
    phone: z.string().trim().max(20).nullable().optional(),
    priceNotes: z.string().trim().max(1000).nullable().optional(),
    budgetRange: z.string().trim().max(80).nullable().optional(),
    partnerStatus: z.enum(VENDOR_PARTNER_STATUSES).optional(),
    adminNotes: z.string().trim().max(2000).nullable().optional(),
    isDemo: z.boolean().optional(),
    active: z.boolean().optional(),
  })
  .strict();

const HOUR = 3_600_000;
const iso = z.string().datetime({ offset: true });

export const adminVendorRoutes = new Hono<AppEnv>()
  /** All services, active or not, for admin screens. */
  .get("/services", async (c) => {
    const rows = await c.get("db").select().from(services).orderBy(services.sort);
    return c.json({ services: rows });
  })

  /** Quotes of one lead, including the admin-only amount note. */
  .get("/leads/:id/quotes", async (c) => {
    const rows = await c.get("db").select().from(quotes).where(eq(quotes.leadId, c.req.param("id"))).orderBy(desc(quotes.id));
    return c.json({ quotes: rows });
  })

  // ---------------- Services ----------------
  .post("/services", async (c) => {
    const body = await readBody(c, z.object({ slug: z.string().regex(SERVICE_SLUG_RE), name: z.string().trim().min(1).max(60), sort: z.number().int().optional() }).strict());
    if (!body) return fail(c, 400, "bad_request", "Slug: lowercase letters and _ only. Name: up to 60 characters.");
    const db = c.get("db");
    const admin = c.get("user")!;
    if (await db.query.services.findFirst({ where: eq(services.slug, body.slug) })) {
      return fail(c, 409, "exists", "A service with this slug already exists.");
    }
    const svcId = `svc_${body.slug}`;
    // One transaction: the service, a "Not started" row for every existing wedding, and the audit row.
    const [inserted] = await db.batch([
      db.insert(services).values({ id: svcId, slug: body.slug, name: body.name, sort: body.sort ?? 500 }).returning(),
      db
        .insert(weddingServices)
        .select((qb) =>
          qb
            .select({
              id: sql<string>`${weddings.id} || ':' || ${svcId}`.as("id"),
              weddingId: weddings.id,
              serviceId: sql<string>`${svcId}`.as("service_id"),
              status: sql<"not_started">`'not_started'`.as("status"),
              statusChangedBy: sql<string | null>`NULL`.as("status_changed_by"),
              createdAt: sql<Date>`(cast(unixepoch('subsec') * 1000 as integer))`.as("created_at"),
              updatedAt: sql<Date>`(cast(unixepoch('subsec') * 1000 as integer))`.as("updated_at"),
            })
            .from(weddings)
            // "WHERE 1" lets SQLite tell the SELECT apart from the ON CONFLICT clause.
            .where(sql`1 = 1`),
        )
        .onConflictDoNothing(),
      auditQuery(db, { actorId: admin.id, action: "service_add", entity: "service", entityId: svcId, after: body }),
    ]);
    const svc = inserted[0];
    return c.json({ service: svc }, 201);
  })

  .patch("/services/:id", async (c) => {
    const body = await readBody(c, z.object({ name: z.string().trim().min(1).max(60).optional(), sort: z.number().int().optional(), active: z.boolean().optional() }).strict());
    if (!body) return fail(c, 400, "bad_request", "Send name, sort or active.");
    const db = c.get("db");
    const admin = c.get("user")!;
    const svc = await db.query.services.findFirst({ where: eq(services.id, c.req.param("id")) });
    if (!svc) return fail(c, 404, "not_found", "No such service.");
    await db.batch([
      db.update(services).set(body).where(eq(services.id, svc.id)),
      auditQuery(db, { actorId: admin.id, action: "service_edit", entity: "service", entityId: svc.id, before: { name: svc.name, sort: svc.sort, active: svc.active }, after: body }),
    ]);
    return c.json({ ok: true });
  })

  // ---------------- Vendors ----------------
  .get("/vendors", async (c) => {
    const serviceId = c.req.query("serviceId");
    const rows = await c.get("db").select().from(vendors).where(serviceId ? eq(vendors.serviceId, serviceId) : sql`1 = 1`).orderBy(vendors.serviceId, vendors.name);
    return c.json({ vendors: rows });
  })

  .post("/vendors", async (c) => {
    const body = await readBody(c, vendorFields);
    if (!body) return fail(c, 400, "bad_request", "Please check the vendor details.");
    const db = c.get("db");
    const admin = c.get("user")!;
    if (!(await db.query.services.findFirst({ where: eq(services.id, body.serviceId) }))) return fail(c, 400, "bad_service", "Pick a service.");
    const [v] = await db.insert(vendors).values(body).returning();
    await auditQuery(db, { actorId: admin.id, action: "vendor_add", entity: "vendor", entityId: v!.id, after: body });
    return c.json({ vendor: v }, 201);
  })

  .patch("/vendors/:id", async (c) => {
    const body = await readBody(c, vendorFields.partial());
    if (!body) return fail(c, 400, "bad_request", "Please check the vendor details.");
    const db = c.get("db");
    const admin = c.get("user")!;
    const v = await db.query.vendors.findFirst({ where: eq(vendors.id, c.req.param("id")) });
    if (!v) return fail(c, 404, "not_found", "No such vendor.");
    await db.batch([
      db.update(vendors).set(body).where(eq(vendors.id, v.id)),
      auditQuery(db, { actorId: admin.id, action: "vendor_edit", entity: "vendor", entityId: v.id, before: v, after: body }),
    ]);
    return c.json({ ok: true });
  })

  /** Delete (e.g. a demo vendor). A vendor with leads is switched off instead, to keep history. */
  .delete("/vendors/:id", async (c) => {
    const db = c.get("db");
    const admin = c.get("user")!;
    const v = await db.query.vendors.findFirst({ where: eq(vendors.id, c.req.param("id")) });
    if (!v) return fail(c, 404, "not_found", "No such vendor.");
    const used = await db.query.leads.findFirst({ where: eq(leads.vendorId, v.id) });
    if (used) {
      await db.batch([
        db.update(vendors).set({ active: false }).where(eq(vendors.id, v.id)),
        auditQuery(db, { actorId: admin.id, action: "vendor_deactivate", entity: "vendor", entityId: v.id, before: { active: v.active }, after: { active: false } }),
      ]);
      return c.json({ deleted: false, deactivated: true, message: "This vendor has requests, so it was switched off instead of deleted." });
    }
    await db.batch([
      db.delete(vendors).where(eq(vendors.id, v.id)),
      auditQuery(db, { actorId: admin.id, action: "vendor_delete", entity: "vendor", entityId: v.id, before: v }),
    ]);
    return c.json({ deleted: true });
  })

  .post("/vendors/:id/ai-notes", async (c) => {
    const body = await readBody(c, z.object({ text: z.string().trim().min(1).max(1000) }).strict());
    if (!body) return fail(c, 400, "bad_request", "Write a note of 1 to 1000 characters.");
    const db = c.get("db");
    const admin = c.get("user")!;
    const vendorId = c.req.param("id");
    if (!(await db.query.vendors.findFirst({ where: eq(vendors.id, vendorId) }))) return fail(c, 404, "not_found", "No such vendor.");
    const [n] = await db.batch([
      db.insert(aiNotes).values({ vendorId, text: body.text, authorId: admin.id }).returning(),
      auditQuery(db, { actorId: admin.id, action: "vendor_ai_note", entity: "vendor", entityId: vendorId, after: body }),
    ]);
    return c.json({ note: n[0] }, 201);
  })

  // ---------------- Leads ----------------
  /** Who asked, service, vendor, status, timers and the consent proof. Overdue quotes first. */
  .get("/leads", async (c) => {
    const status = c.req.query("status");
    const rows = await c
      .get("db")
      .select({
        id: leads.id,
        status: leads.status,
        quoteDueAt: leads.quoteDueAt,
        nextCallAt: leads.nextCallAt,
        qualityScore: leads.qualityScore,
        consentAt: leads.consentAt,
        consentText: messages.text,
        createdAt: leads.createdAt,
        customerName: users.name,
        customerPhone: users.phone,
        userId: users.id,
        weddingId: weddings.id,
        weddingDate: weddings.weddingDate,
        serviceName: services.name,
        vendorName: vendors.name,
        vendorPhone: vendors.phone,
      })
      .from(leads)
      .innerJoin(weddings, eq(weddings.id, leads.weddingId))
      .innerJoin(users, eq(users.id, weddings.ownerUserId))
      .innerJoin(services, eq(services.id, leads.serviceId))
      .innerJoin(vendors, eq(vendors.id, leads.vendorId))
      .leftJoin(messages, eq(messages.id, leads.consentMsgId))
      .where(status && (LEAD_STATUSES as readonly string[]).includes(status) ? eq(leads.status, status as (typeof LEAD_STATUSES)[number]) : sql`${leads.status} NOT IN ('booked', 'lost')`)
      .orderBy(sql`${leads.quoteDueAt} IS NULL`, asc(leads.quoteDueAt), desc(leads.id))
      .limit(200);
    const now = Date.now();
    return c.json({
      leads: rows.map((r) => ({
        ...r,
        quoteOverdue: r.quoteDueAt !== null && r.quoteDueAt.getTime() < now && ["quote_requested", "contacted", "new"].includes(r.status),
        callDue: r.nextCallAt !== null && r.nextCallAt.getTime() < now,
      })),
    });
  })

  .patch("/leads/:id", async (c) => {
    const body = await readBody(
      c,
      z
        .object({
          status: z.enum(LEAD_STATUSES).optional(),
          quoteDueAt: iso.nullable().optional(),
          nextCallAt: iso.nullable().optional(),
          qualityScore: z.number().int().min(0).max(100).optional(),
        })
        .strict(),
    );
    if (!body) return fail(c, 400, "bad_request", "Please check the lead update.");
    const db = c.get("db");
    const admin = c.get("user")!;
    const lead = await db.query.leads.findFirst({ where: eq(leads.id, c.req.param("id")) });
    if (!lead) return fail(c, 404, "not_found", "No such lead.");
    const set: Partial<typeof leads.$inferInsert> = {};
    if (body.status) set.status = body.status;
    if (body.qualityScore !== undefined) set.qualityScore = body.qualityScore;
    if (body.quoteDueAt !== undefined) set.quoteDueAt = body.quoteDueAt ? new Date(body.quoteDueAt) : null;
    if (body.nextCallAt !== undefined) set.nextCallAt = body.nextCallAt ? new Date(body.nextCallAt) : null;
    // Asking a vendor for a quote starts the 24-hour timer unless one is given.
    if (body.status === "quote_requested" && body.quoteDueAt === undefined && !lead.quoteDueAt) set.quoteDueAt = new Date(Date.now() + 24 * HOUR);
    await db.batch([
      db.update(leads).set(set).where(eq(leads.id, lead.id)),
      auditQuery(db, { actorId: admin.id, action: "lead_edit", entity: "lead", entityId: lead.id, before: { status: lead.status }, after: set }),
    ]);
    return c.json({ ok: true });
  })

  // ---------------- Quotes ----------------
  .post("/leads/:id/quotes", async (c) => {
    const body = await readBody(c, z.object({ summary: z.string().trim().min(1).max(600), amountNote: z.string().trim().max(300).optional() }).strict());
    if (!body) return fail(c, 400, "bad_request", "Write a short quote summary.");
    const db = c.get("db");
    const admin = c.get("user")!;
    const lead = await db.query.leads.findFirst({ where: eq(leads.id, c.req.param("id")) });
    if (!lead) return fail(c, 404, "not_found", "No such lead.");
    const [q] = await db.batch([
      db.insert(quotes).values({ leadId: lead.id, summary: body.summary, amountNote: body.amountNote ?? null, createdBy: admin.id }).returning(),
      db.update(leads).set({ status: "quote_received", quoteDueAt: null }).where(eq(leads.id, lead.id)),
      auditQuery(db, { actorId: admin.id, action: "quote_add", entity: "lead", entityId: lead.id, after: body }),
    ]);
    return c.json({ quote: q[0] }, 201);
  })

  /** Staff sent the quote on WhatsApp: mark it shared, so the user and the AI can see it. */
  .post("/quotes/:id/shared", async (c) => {
    const db = c.get("db");
    const admin = c.get("user")!;
    const q = await db.query.quotes.findFirst({ where: eq(quotes.id, c.req.param("id")) });
    if (!q) return fail(c, 404, "not_found", "No such quote.");
    // Already marked: do not notify the family a second time.
    if (q.sharedOnWhatsappAt) return c.json({ ok: true, alreadyShared: true });
    const lead = (await db.query.leads.findFirst({ where: eq(leads.id, q.leadId) }))!;
    const wedding = (await db.query.weddings.findFirst({ where: eq(weddings.id, lead.weddingId) }))!;
    const vendor = (await db.query.vendors.findFirst({ where: eq(vendors.id, lead.vendorId) }))!;
    const svc = (await db.query.services.findFirst({ where: eq(services.id, lead.serviceId) }))!;
    await db.batch([
      db.update(quotes).set({ sharedOnWhatsappAt: new Date() }).where(eq(quotes.id, q.id)),
      db.update(leads).set({ status: "shared_with_user" }).where(eq(leads.id, lead.id)),
      db.insert(notifications).values({ userId: wedding.ownerUserId, type: "quote_shared", title: `Quote from ${vendor.name}`, body: LEAD_STATUS_FOR_USER.shared_with_user, link: `/services/${svc.slug}` }),
      auditQuery(db, { actorId: admin.id, action: "quote_shared", entity: "quote", entityId: q.id }),
    ]);
    return c.json({ ok: true });
  })

  // ---------------- Meetings ----------------
  .get("/meetings", async (c) => {
    const status = c.req.query("status") ?? "requested";
    const rows = await c
      .get("db")
      .select({ meeting: meetings, customerName: users.name, customerPhone: users.phone, userId: users.id })
      .from(meetings)
      .innerJoin(weddings, eq(weddings.id, meetings.weddingId))
      .innerJoin(users, eq(users.id, weddings.ownerUserId))
      .where((MEETING_STATUSES as readonly string[]).includes(status) ? eq(meetings.status, status as (typeof MEETING_STATUSES)[number]) : sql`1 = 1`)
      .orderBy(asc(meetings.preferredDate))
      .limit(200);
    return c.json({ meetings: rows.map((r) => ({ ...r.meeting, customerName: r.customerName, customerPhone: r.customerPhone, userId: r.userId })) });
  })

  /** After the phone call: confirm (the user is notified), mark done, or cancel. */
  .patch("/meetings/:id", async (c) => {
    const body = await readBody(c, z.object({ status: z.enum(["confirmed", "done", "cancelled"]), staffNote: z.string().max(500).optional() }).strict());
    if (!body) return fail(c, 400, "bad_request", "Status must be confirmed, done or cancelled.");
    const db = c.get("db");
    const admin = c.get("user")!;
    const m = await db.query.meetings.findFirst({ where: eq(meetings.id, c.req.param("id")) });
    if (!m) return fail(c, 404, "not_found", "No such meeting.");
    const wedding = (await db.query.weddings.findFirst({ where: eq(weddings.id, m.weddingId) }))!;
    await db.batch([
      db
        .update(meetings)
        .set({ status: body.status, staffNote: body.staffNote ?? m.staffNote, ...(body.status === "confirmed" ? { confirmedAt: new Date(), confirmedBy: admin.id } : {}) })
        .where(eq(meetings.id, m.id)),
      db.insert(notifications).values({ userId: wedding.ownerUserId, type: "meeting", title: MEETING_STATUS_FOR_USER[body.status], body: `${m.preferredDate}`, link: "/meetings" }),
      auditQuery(db, { actorId: admin.id, action: "meeting_" + body.status, entity: "meeting", entityId: m.id, before: { status: m.status }, after: body }),
    ]);
    return c.json({ ok: true });
  });

