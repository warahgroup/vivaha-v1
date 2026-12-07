import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { requireUser } from "../auth/middleware";
import { users } from "../db/schema";
import { fail } from "../lib/errors";
import type { AppEnv, UserRow } from "../types";

/** Only these user fields ever leave the API for the user themselves. */
export function publicUser(u: UserRow) {
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    image: u.image,
    phone: u.phone,
    role: u.role,
    status: u.status,
    consentGiven: u.consentAt !== null,
    chatPausedUntil: u.chatPausedUntil?.toISOString() ?? null,
  };
}

/** Indian mobile number: 10 digits starting 6-9, with or without +91 / 0. Stored as +91XXXXXXXXXX. */
export function normalisePhone(raw: string): string | null {
  const digits = raw.replace(/[\s\-()]/g, "");
  const m = /^(?:\+91|91|0)?([6-9]\d{9})$/.exec(digits);
  return m ? `+91${m[1]}` : null;
}

const patchBody = z
  .object({
    /** Optional. Empty string removes it. */
    phone: z.string().max(20).optional(),
    /** The privacy consent tick box. Can only be given here; withdrawing = delete my data. */
    consent: z.literal(true).optional(),
  })
  .strict();

export const meRoutes = new Hono<AppEnv>()
  .get("/", requireUser({ allowBlocked: true }), (c) => c.json({ user: publicUser(c.get("user")!) }))
  .patch("/", requireUser(), async (c) => {
    const parsed = patchBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return fail(c, 400, "bad_request", "Please check the details and try again.");
    const user = c.get("user")!;
    const set: Partial<typeof users.$inferInsert> = {};

    if (parsed.data.phone !== undefined) {
      if (parsed.data.phone.trim() === "") set.phone = null;
      else {
        const phone = normalisePhone(parsed.data.phone);
        if (!phone) return fail(c, 400, "bad_phone", "Please enter a 10-digit Indian mobile number.");
        set.phone = phone;
      }
    }
    if (parsed.data.consent && !user.consentAt) set.consentAt = new Date();

    if (Object.keys(set).length === 0) return c.json({ user: publicUser(user) });
    const db = c.get("db");
    const [updated] = await db.update(users).set(set).where(eq(users.id, user.id)).returning();
    return c.json({ user: publicUser(updated!) });
  });
