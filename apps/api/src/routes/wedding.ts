import { and, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { BUDGET_BANDS, SERVICE_STATUS_LABELS, type FactKey } from "@vivaha/shared";
import { requireUser } from "../auth/middleware";
import type { Db } from "../db/client";
import { chats, memoryFacts, muhurthamDays, services, weddingServices, weddings } from "../db/schema";
import { isPastWeddingDate, isWeddingDate } from "../lib/dates";
import { fail } from "../lib/errors";
import { factWriteQueries, type FactWrite } from "../memory/store";
import type { AppEnv } from "../types";

type WeddingRow = typeof weddings.$inferSelect;

/** What the user sees of their wedding. share_token and archive state are not exposed here. */
export function publicWedding(w: WeddingRow) {
  return {
    id: w.id,
    brideName: w.brideName,
    groomName: w.groomName,
    weddingDate: w.weddingDate,
    venueText: w.venueText,
    guestCount: w.guestCount,
    budgetBand: w.budgetBand,
    city: w.city,
    version: w.version,
  };
}

export async function getOwnWedding(db: Db, userId: string) {
  return db.query.weddings.findFirst({ where: eq(weddings.ownerUserId, userId) });
}

export async function serviceStatuses(db: Db, weddingId: string) {
  const rows = await db
    .select({ slug: services.slug, name: services.name, status: weddingServices.status })
    .from(weddingServices)
    .innerJoin(services, eq(services.id, weddingServices.serviceId))
    .where(and(eq(weddingServices.weddingId, weddingId), eq(services.active, true)))
    .orderBy(services.sort);
  return rows.map((r) => ({ ...r, ...SERVICE_STATUS_LABELS[r.status] }));
}

/**
 * Create the wedding, its service rows and the main assistant chat.
 * Safe to call twice, or from two devices at once: the unique owner key means
 * only one wedding is ever made, and the other call just reads it back.
 */
export async function ensureWedding(db: Db, userId: string): Promise<WeddingRow> {
  const existing = await getOwnWedding(db, userId);
  if (existing) return existing;

  await db.insert(weddings).values({ ownerUserId: userId }).onConflictDoNothing();
  const wedding = (await getOwnWedding(db, userId))!;
  const active = await db.select({ id: services.id }).from(services).where(eq(services.active, true));
  await db.batch([
    db
      .insert(weddingServices)
      .values(active.map((s) => ({ id: `${wedding.id}:${s.id}`, weddingId: wedding.id, serviceId: s.id })))
      .onConflictDoNothing(),
    db
      .insert(chats)
      .values({ weddingId: wedding.id, kind: "assistant", chatKey: "assistant" })
      .onConflictDoNothing(),
  ]);
  return wedding;
}

const patchBody = z
  .object({
    /** The version the app last read. A stale version means another device changed it first. */
    version: z.number().int().positive(),
    brideName: z.string().trim().max(80).nullable().optional(),
    groomName: z.string().trim().max(80).nullable().optional(),
    weddingDate: z.string().nullable().optional(),
    venueText: z.string().trim().max(160).nullable().optional(),
    guestCount: z.number().int().min(1).max(20000).nullable().optional(),
    budgetBand: z.enum(BUDGET_BANDS).nullable().optional(),
  })
  .strict();

/** Profile field -> memory fact, so the AI always sees what the user typed in the profile. */
const FIELD_TO_FACT: Partial<Record<keyof z.infer<typeof patchBody>, FactKey>> = {
  brideName: "bride_name",
  groomName: "groom_name",
  weddingDate: "wedding_date",
  venueText: "venue",
  guestCount: "guest_count",
};

export const weddingRoutes = new Hono<AppEnv>()
  .use("*", requireUser())

  .post("/", async (c) => {
    const user = c.get("user")!;
    if (!user.consentAt) {
      return fail(c, 403, "consent_required", "Please accept the privacy terms before we save your wedding details.");
    }
    const db = c.get("db");
    const wedding = await ensureWedding(db, user.id);
    return c.json({ wedding: publicWedding(wedding), services: await serviceStatuses(db, wedding.id) }, 201);
  })

  .get("/", async (c) => {
    const db = c.get("db");
    const wedding = await getOwnWedding(db, c.get("user")!.id);
    if (!wedding) return fail(c, 404, "no_wedding", "You have not started planning yet.");
    return c.json({ wedding: publicWedding(wedding), services: await serviceStatuses(db, wedding.id) });
  })

  .patch("/", async (c) => {
    const parsed = patchBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return fail(c, 400, "bad_request", "Please check the details and try again.");
    const { version, ...fields } = parsed.data;
    const db = c.get("db");
    const user = c.get("user")!;
    const wedding = await getOwnWedding(db, user.id);
    if (!wedding) return fail(c, 404, "no_wedding", "You have not started planning yet.");

    // Empty strings mean "clear it".
    for (const k of ["brideName", "groomName", "venueText"] as const) {
      if (fields[k] === "") fields[k] = null;
    }

    let dateWarning: string | null = null;
    if (fields.weddingDate) {
      if (!isWeddingDate(fields.weddingDate)) {
        return fail(c, 400, "bad_date", "Please pick a real date, or just the month if the day is not fixed yet.");
      }
      if (isPastWeddingDate(fields.weddingDate)) {
        return fail(c, 400, "past_date", "This date has already passed. Please pick a future date.");
      }
      const day = await db.query.muhurthamDays.findFirst({ where: eq(muhurthamDays.date, fields.weddingDate) });
      if (day?.kind === "avoid") {
        dateWarning = day.note ?? "Many families avoid this date. Please check with your family priest.";
      }
    }

    const facts: FactWrite[] = [];
    for (const [field, key] of Object.entries(FIELD_TO_FACT) as [keyof typeof fields, FactKey][]) {
      const v = fields[field];
      if (v !== undefined && v !== null) facts.push({ scope: "wedding", key, value: v });
    }
    if (fields.budgetBand) {
      // Merge the band into what chat already knows (amount, note) instead of replacing it.
      const cur = await db.query.memoryFacts.findFirst({
        where: and(eq(memoryFacts.weddingId, wedding.id), eq(memoryFacts.scope, "wedding"), eq(memoryFacts.key, "budget")),
      });
      const old = cur ? (JSON.parse(cur.valueJson) as Record<string, unknown>) : {};
      facts.push({ scope: "wedding", key: "budget", value: { ...old, band: fields.budgetBand } });
    }
    // A field cleared on the profile is forgotten by the AI too (unless staff set it).
    const cleared: FactKey[] = [];
    for (const [field, key] of Object.entries(FIELD_TO_FACT) as [keyof typeof fields, FactKey][]) {
      if (fields[field] === null) cleared.push(key);
    }

    // Optimistic lock: only succeeds if nobody changed the wedding since the app read it.
    const [updated] = await db
      .update(weddings)
      .set({ ...fields, version: sql`${weddings.version} + 1` })
      .where(and(eq(weddings.id, wedding.id), eq(weddings.version, version)))
      .returning();
    if (!updated) {
      return c.json(
        {
          error: "changed_elsewhere",
          message: "These details were changed on another device. We have loaded the latest version.",
          wedding: publicWedding(wedding),
        },
        409,
      );
    }
    const factQueries = [
      ...factWriteQueries(db, wedding.id, facts, { type: "user", id: user.id }),
      ...cleared.map((key) =>
        db
          .delete(memoryFacts)
          .where(
            and(
              eq(memoryFacts.weddingId, wedding.id),
              eq(memoryFacts.scope, "wedding"),
              eq(memoryFacts.key, key),
              sql`${memoryFacts.setBy} <> 'admin'`,
            ),
          ),
      ),
    ];
    if (factQueries.length > 0) await db.batch(factQueries as [(typeof factQueries)[number], ...typeof factQueries]);

    return c.json({ wedding: publicWedding(updated), dateWarning });
  });
