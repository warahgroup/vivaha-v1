import { and, asc, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { requireUser } from "../auth/middleware";
import { emergencyContacts } from "../db/schema";
import { readBody } from "../lib/body";
import { fail } from "../lib/errors";
import type { AppEnv } from "../types";
import { normalisePhone } from "./me";
import { getOwnWedding } from "./wedding";

export const MAX_CONTACTS = 20;
const body = z.object({ name: z.string().trim().min(1).max(80), relation: z.string().trim().min(1).max(40), phone: z.string().max(20) }).strict();

function publicContact(c: typeof emergencyContacts.$inferSelect) {
  return { id: c.id, name: c.name, relation: c.relation, phone: c.phone, whatsappUrl: `https://wa.me/${c.phone.replace("+", "")}` };
}

/** Emergency contacts: bride, groom, parents, planner, family, key vendors. WhatsApp first. */
export const contactRoutes = new Hono<AppEnv>()
  .use("*", requireUser())
  .get("/", async (c) => {
    const db = c.get("db");
    const wedding = await getOwnWedding(db, c.get("user")!.id);
    if (!wedding) return c.json({ contacts: [] });
    const rows = await db.select().from(emergencyContacts).where(eq(emergencyContacts.weddingId, wedding.id)).orderBy(asc(emergencyContacts.sort), asc(emergencyContacts.id));
    return c.json({ contacts: rows.map(publicContact) });
  })
  .post("/", async (c) => {
    const b = await readBody(c, body);
    if (!b) return fail(c, 400, "bad_request", "Please fill in name, relation and phone.");
    const phone = normalisePhone(b.phone);
    if (!phone) return fail(c, 400, "bad_phone", "Please enter a 10-digit Indian mobile number.");
    const db = c.get("db");
    const wedding = await getOwnWedding(db, c.get("user")!.id);
    if (!wedding) return fail(c, 409, "no_wedding", "Start planning first.");
    const [n] = await db.select({ n: sql<number>`count(*)` }).from(emergencyContacts).where(eq(emergencyContacts.weddingId, wedding.id));
    if ((n?.n ?? 0) >= MAX_CONTACTS) return fail(c, 409, "too_many", `You can save up to ${MAX_CONTACTS} contacts.`);
    const [row] = await db.insert(emergencyContacts).values({ weddingId: wedding.id, name: b.name, relation: b.relation, phone }).returning();
    return c.json({ contact: publicContact(row!) }, 201);
  })
  .patch("/:id", async (c) => {
    const b = await readBody(c, body.partial());
    if (!b) return fail(c, 400, "bad_request", "Please check the contact details.");
    const set: Partial<typeof emergencyContacts.$inferInsert> = { ...b };
    if (b.phone !== undefined) {
      const phone = normalisePhone(b.phone);
      if (!phone) return fail(c, 400, "bad_phone", "Please enter a 10-digit Indian mobile number.");
      set.phone = phone;
    }
    const db = c.get("db");
    const wedding = await getOwnWedding(db, c.get("user")!.id);
    if (!wedding) return fail(c, 409, "no_wedding", "Start planning first.");
    const done = await db.update(emergencyContacts).set(set).where(and(eq(emergencyContacts.id, c.req.param("id")), eq(emergencyContacts.weddingId, wedding.id))).returning();
    if (!done.length) return fail(c, 404, "not_found", "We could not find that contact.");
    return c.json({ contact: publicContact(done[0]!) });
  })
  .delete("/:id", async (c) => {
    const db = c.get("db");
    const wedding = await getOwnWedding(db, c.get("user")!.id);
    if (!wedding) return fail(c, 409, "no_wedding", "Start planning first.");
    const gone = await db.delete(emergencyContacts).where(and(eq(emergencyContacts.id, c.req.param("id")), eq(emergencyContacts.weddingId, wedding.id))).returning({ id: emergencyContacts.id });
    if (!gone.length) return fail(c, 404, "not_found", "We could not find that contact.");
    return c.json({ ok: true });
  });
