import { and, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { makeSignature } from "better-auth/crypto";
import { z } from "zod";
import { rateCounters, sessions, users, weddings } from "../db/schema";
import { readBody } from "../lib/body";
import { fail } from "../lib/errors";
import { safeEqual } from "../routes/internal";
import type { AppEnv } from "../types";
import { DEMO_EMAIL_DOMAIN, demoOn, isDemoEmail } from "./mode";
import { clearDemoFamily, seedDemoFamily } from "./seed";

const WINDOW = 10 * 60_000;
const MAX_FAILS = 20;

const DEMO_USERS = {
  family: { id: "demo_family", name: "Priya (Demo family)", email: `family${DEMO_EMAIL_DOMAIN}`, role: "user" as const },
  admin: { id: "demo_admin", name: "Demo Admin", email: `admin${DEMO_EMAIL_DOMAIN}`, role: "admin" as const },
};

/** Preview mode only: log in as a demo family or demo admin with the passcode, and reset the demo data. */
export const demoRoutes = new Hono<AppEnv>()
  .use("*", async (c, next) => {
    if (!demoOn(c.env)) return fail(c, 404, "not_found", "This page does not exist.");
    await next();
  })

  .post("/login", async (c) => {
    const body = await readBody(c, z.object({ passcode: z.string().max(200), as: z.enum(["family", "admin"]) }).strict());
    if (!body) return fail(c, 400, "bad_request", "Type the preview passcode.");
    const db = c.get("db");
    const windowStart = Math.floor(Date.now() / WINDOW) * WINDOW;
    const counter = await db.query.rateCounters.findFirst({ where: and(eq(rateCounters.key, "demo_login_fail"), eq(rateCounters.windowStart, windowStart)) });
    if ((counter?.count ?? 0) >= MAX_FAILS) return fail(c, 429, "too_many", "Too many wrong passcodes. Try again in 10 minutes.");
    if (!safeEqual(body.passcode, c.env.DEMO_PASSCODE!)) {
      await db
        .insert(rateCounters)
        .values({ key: "demo_login_fail", windowStart, count: 1 })
        .onConflictDoUpdate({ target: [rateCounters.key, rateCounters.windowStart], set: { count: sql`${rateCounters.count} + 1` } });
      return fail(c, 403, "wrong_passcode", "That passcode is not right.");
    }

    const who = DEMO_USERS[body.as];
    await db
      .insert(users)
      .values({ id: who.id, name: who.name, email: who.email, emailVerified: true, role: who.role, status: "active", consentAt: new Date() })
      .onConflictDoUpdate({ target: users.id, set: { role: who.role, status: "active", deleteRequestedAt: null, chatPausedUntil: null } });
    if (body.as === "family" && !(await db.query.weddings.findFirst({ where: eq(weddings.ownerUserId, who.id) }))) {
      await seedDemoFamily(db, who.id);
    }

    const token = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(24)))).replace(/[+/=]/g, "x");
    await db.insert(sessions).values({ id: `demo_${token.slice(0, 12)}`, token, userId: who.id, expiresAt: new Date(Date.now() + 86_400_000) });
    const secure = c.env.BETTER_AUTH_URL.startsWith("https://");
    const name = `${secure ? "__Secure-" : ""}better-auth.session_token`;
    const value = encodeURIComponent(`${token}.${await makeSignature(token, c.env.BETTER_AUTH_SECRET!)}`);
    c.header("Set-Cookie", `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=86400${secure ? "; Secure" : ""}`);
    return c.json({ ok: true, next: body.as === "admin" ? "/admin" : "/" });
  })

  /** Put the demo family back to the starting example data. */
  .post("/reset", async (c) => {
    const user = c.get("user");
    if (!user || !isDemoEmail(user.email)) return fail(c, 403, "demo_only", "Only demo accounts can reset the demo.");
    const db = c.get("db");
    await clearDemoFamily(db, DEMO_USERS.family.id);
    await seedDemoFamily(db, DEMO_USERS.family.id);
    return c.json({ ok: true });
  });
