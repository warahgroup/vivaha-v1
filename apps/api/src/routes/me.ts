import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { requireUser } from "../auth/middleware";
import { adminAlerts, sessions, users } from "../db/schema";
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

export const DELETE_GRACE_DAYS = 7;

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
  })
  /**
   * Delete my data. Chat stops at once and every device is logged out.
   * Staff can review for 7 days (e.g. an accidental tap); after that the nightly job deletes everything.
   */
  .post("/delete", requireUser({ allowBlocked: true }), async (c) => {
    const body = await c.req.json().catch(() => null);
    if (!body || body.confirm !== "DELETE") {
      return fail(c, 400, "confirm_needed", 'Type DELETE to confirm. This removes your wedding, chats and memory.');
    }
    const db = c.get("db");
    const user = c.get("user")!;
    await db.batch([
      db.update(users).set({ deleteRequestedAt: new Date() }).where(eq(users.id, user.id)),
      db.delete(sessions).where(eq(sessions.userId, user.id)),
      db.insert(adminAlerts).values({
        type: "delete_request",
        refId: user.id,
        detail: `Delete-my-data request. Data is removed automatically after ${DELETE_GRACE_DAYS} days.`,
      }),
    ]);
    return c.json({
      ok: true,
      message: `Your data will be deleted within ${DELETE_GRACE_DAYS} days. You have been logged out on all devices.`,
    });
  });
