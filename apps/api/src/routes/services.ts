import { and, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import {
  LEAD_STATUS_FOR_USER,
  MEETING_SLOTS,
  MEETING_SLOT_LABELS,
  MEETING_STATUS_FOR_USER,
  SERVICE_STATUS_LABELS,
} from "@vivaha/shared";
import { requireUser } from "../auth/middleware";
import type { Db } from "../db/client";
import { adminAlerts, chats, images, leads, learnArticles, meetings, messages, quotes, services, vendors, weddingServices } from "../db/schema";
import { readBody } from "../lib/body";
import { isRealDate, todayIST } from "../lib/dates";
import { fail } from "../lib/errors";
import { leadScore } from "../lib/lead-score";
import type { AppEnv } from "../types";
import { getOwnWedding } from "./wedding";

/** Vendor fields a user may see. Phone and price notes are never included. */
export async function publicVendors(db: Db, serviceId: string) {
  const rows = await db
    .select({ id: vendors.id, name: vendors.name, area: vendors.area, about: vendors.about, isDemo: vendors.isDemo, ratingAvg: vendors.ratingAvg })
    .from(vendors)
    .where(and(eq(vendors.serviceId, serviceId), eq(vendors.active, true)))
    .orderBy(desc(vendors.ratingAvg), vendors.name);
  const imgs = rows.length
    ? await db
        .select({ id: images.id, vendorId: images.vendorId, caption: images.caption })
        .from(images)
        .where(inArray(images.vendorId, rows.map((r) => r.id)))
    : [];
  return rows.map((v) => ({
    ...v,
    images: imgs.filter((i) => i.vendorId === v.id).map((i) => ({ id: i.id, url: `/api/images/${i.id}`, caption: i.caption })),
  }));
}

/** Quotes staff has shared with this family for one service (summaries only), for the AI to compare. */
export async function sharedQuotes(db: Db, weddingId: string, serviceId: string) {
  return db
    .select({ vendorName: vendors.name, summary: quotes.summary, sharedAt: quotes.sharedOnWhatsappAt })
    .from(quotes)
    .innerJoin(leads, eq(leads.id, quotes.leadId))
    .innerJoin(vendors, eq(vendors.id, leads.vendorId))
    .where(and(eq(leads.weddingId, weddingId), eq(leads.serviceId, serviceId), isNotNull(quotes.sharedOnWhatsappAt)));
}

async function serviceChat(db: Db, weddingId: string, svc: { id: string; slug: string }) {
  const chatKey = `service:${svc.slug}`;
  await db.insert(chats).values({ weddingId, chatKey, kind: "service", serviceId: svc.id }).onConflictDoNothing();
  return (await db.query.chats.findFirst({ where: and(eq(chats.weddingId, weddingId), eq(chats.chatKey, chatKey)) }))!;
}

const leadBody = z
  .object({
    vendorId: z.string().min(1).max(64),
    /** The user tapped "Yes, share my details" on the consent card. Nothing else is accepted. */
    consent: z.literal(true),
    clientMsgId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
  })
  .strict();

const meetingBody = z
  .object({
    serviceSlug: z.string().max(40).optional(),
    leadId: z.string().max(64).optional(),
    preferredDate: z.string(),
    slot: z.enum(MEETING_SLOTS),
  })
  .strict();

export const MAX_OPEN_MEETINGS = 3;

// Mounted at /api, so middleware goes on each route (a "*" here would catch every /api path).
export const serviceRoutes = new Hono<AppEnv>()

  /** One service screen: status, guide, vendors, this family's requests, quotes and meetings. */
  .get("/services/:slug", requireUser(), async (c) => {
    const db = c.get("db");
    const svc = await db.query.services.findFirst({ where: and(eq(services.slug, c.req.param("slug")), eq(services.active, true)) });
    if (!svc) return fail(c, 404, "not_found", "This service does not exist.");
    const wedding = await getOwnWedding(db, c.get("user")!.id);
    const [vendorList, article, ws, myLeads, myQuotes] = await Promise.all([
      publicVendors(db, svc.id),
      db.query.learnArticles.findFirst({ where: and(eq(learnArticles.serviceId, svc.id), eq(learnArticles.published, true)) }),
      wedding ? db.query.weddingServices.findFirst({ where: and(eq(weddingServices.weddingId, wedding.id), eq(weddingServices.serviceId, svc.id)) }) : undefined,
      wedding
        ? db
            .select({ id: leads.id, vendorName: vendors.name, status: leads.status })
            .from(leads)
            .innerJoin(vendors, eq(vendors.id, leads.vendorId))
            .where(and(eq(leads.weddingId, wedding.id), eq(leads.serviceId, svc.id)))
        : [],
      wedding ? sharedQuotes(db, wedding.id, svc.id) : [],
    ]);
    const status = ws?.status ?? "not_started";
    return c.json({
      service: { slug: svc.slug, name: svc.name, status, ...SERVICE_STATUS_LABELS[status] },
      guide: article ? { title: article.title, intro: article.intro, steps: JSON.parse(article.stepsJson) as string[] } : null,
      vendors: vendorList,
      requests: myLeads.map((l) => ({ ...l, statusText: LEAD_STATUS_FOR_USER[l.status] })),
      quotes: myQuotes.map((q) => ({ vendorName: q.vendorName, summary: q.summary, sharedAt: q.sharedAt?.toISOString() ?? null })),
    });
  })

  /**
   * The user said yes on the consent card: create the lead.
   * Records the yes as a chat message (proof of consent) and tells staff.
   */
  .post("/leads", requireUser(), async (c) => {
    const body = await readBody(c, leadBody);
    if (!body) return fail(c, 400, "consent_required", "Please tap 'Yes, share my details' to continue.");
    const db = c.get("db");
    const user = c.get("user")!;
    const wedding = await getOwnWedding(db, user.id);
    if (!wedding) return fail(c, 409, "no_wedding", "Start planning first.");
    if (!user.phone) {
      return fail(c, 409, "phone_needed", "Please add your phone number so Vivaha staff can call you about this vendor.");
    }
    const vendor = await db.query.vendors.findFirst({ where: and(eq(vendors.id, body.vendorId), eq(vendors.active, true)) });
    if (!vendor) return fail(c, 404, "not_found", "This vendor is not available.");
    const svc = (await db.query.services.findFirst({ where: eq(services.id, vendor.serviceId) }))!;

    const existing = await db.query.leads.findFirst({ where: and(eq(leads.weddingId, wedding.id), eq(leads.vendorId, vendor.id)) });
    if (existing) return c.json({ leadId: existing.id, created: false, message: "Vivaha staff already has your request for this vendor." });

    const chat = await serviceChat(db, wedding.id, svc);
    const score = await leadScore(db, wedding.id, user.id);
    const [yes] = await db
      .insert(messages)
      .values({
        chatId: chat.id,
        weddingId: wedding.id,
        role: "user",
        text: `Yes, share my name, phone number, wedding date and guest count with ${vendor.name}.`,
        clientMsgId: body.clientMsgId,
        aiStatus: "ok",
        extractStatus: "skipped",
      })
      .onConflictDoNothing()
      .returning();
    if (!yes) return fail(c, 409, "duplicate", "This request is already being sent.");

    const ack = `Thank you. Vivaha staff will contact ${vendor.name} and share the quote with you on WhatsApp.`;
    const [created] = await db.batch([
      db
        .insert(leads)
        .values({ weddingId: wedding.id, serviceId: svc.id, vendorId: vendor.id, consentAt: new Date(), consentMsgId: yes.id, qualityScore: score })
        .onConflictDoNothing()
        .returning({ id: leads.id }),
      db.insert(messages).values({ chatId: chat.id, weddingId: wedding.id, role: "assistant", text: ack, replyToId: yes.id, aiStatus: "ok", extractStatus: "skipped" }),
      db.update(chats).set({ lastMessageAt: new Date() }).where(eq(chats.id, chat.id)),
    ]);
    const leadId = created[0]?.id;
    if (leadId) {
      await db.insert(adminAlerts).values({ type: "new_lead", weddingId: wedding.id, refId: leadId, detail: `${svc.name}: ${vendor.name} (score ${score})` });
    }
    return c.json({ leadId, created: Boolean(leadId), message: ack }, 201);
  })

  /** Pick a date and morning/evening; staff calls to confirm. */
  .post("/meetings", requireUser(), async (c) => {
    const body = await readBody(c, meetingBody);
    if (!body) return fail(c, 400, "bad_request", "Please pick a date and morning or evening.");
    const db = c.get("db");
    const user = c.get("user")!;
    const wedding = await getOwnWedding(db, user.id);
    if (!wedding) return fail(c, 409, "no_wedding", "Start planning first.");
    if (!user.phone) return fail(c, 409, "phone_needed", "Please add your phone number so Vivaha staff can call you to confirm.");
    if (!isRealDate(body.preferredDate) || body.preferredDate <= todayIST()) {
      return fail(c, 400, "bad_date", "Please pick a date from tomorrow onwards.");
    }
    if (body.leadId && !(await db.query.leads.findFirst({ where: and(eq(leads.id, body.leadId), eq(leads.weddingId, wedding.id)) }))) {
      return fail(c, 404, "not_found", "We could not find that request.");
    }
    const open = await db.select({ id: meetings.id }).from(meetings).where(and(eq(meetings.weddingId, wedding.id), eq(meetings.status, "requested")));
    if (open.length >= MAX_OPEN_MEETINGS) {
      return fail(c, 409, "too_many", "You already have meetings waiting for a call from Vivaha staff.");
    }
    const [m] = await db
      .insert(meetings)
      .values({ weddingId: wedding.id, leadId: body.leadId ?? null, preferredDate: body.preferredDate, slot: body.slot })
      .returning();
    await db.insert(adminAlerts).values({
      type: "meeting_request",
      weddingId: wedding.id,
      refId: m!.id,
      detail: `${body.preferredDate}, ${MEETING_SLOT_LABELS[body.slot]}${body.serviceSlug ? ` (${body.serviceSlug})` : ""}`,
    });
    return c.json({ meetingId: m!.id, message: "Vivaha staff will call you to confirm the meeting." }, 201);
  })

  .get("/meetings", requireUser(), async (c) => {
    const db = c.get("db");
    const wedding = await getOwnWedding(db, c.get("user")!.id);
    if (!wedding) return c.json({ meetings: [] });
    const rows = await db.select().from(meetings).where(eq(meetings.weddingId, wedding.id)).orderBy(desc(meetings.id));
    return c.json({
      meetings: rows.map((m) => ({
        id: m.id,
        date: m.preferredDate,
        slot: m.slot,
        slotText: MEETING_SLOT_LABELS[m.slot],
        status: m.status,
        statusText: MEETING_STATUS_FOR_USER[m.status],
      })),
    });
  });
