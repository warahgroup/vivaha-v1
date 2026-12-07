import { eq } from "drizzle-orm";
import { createMiddleware } from "hono/factory";
import { getDb } from "../db/client";
import { users } from "../db/schema";
import { auditQuery } from "../lib/audit";
import { fail } from "../lib/errors";
import type { AppEnv, UserRow } from "../types";
import { isBootstrapAdmin } from "./admin";
import { createAuth } from "./auth";
import { demoOn, isDemoEmail } from "../demo/mode";

const HOUR = 60 * 60 * 1000;

/**
 * Runs on every /api request. Puts the db on the context and, when a session
 * cookie is present, the user row read fresh from D1 (so a block or a role
 * change takes effect on the very next request, on every device).
 */
export const loadUser = createMiddleware<AppEnv>(async (c, next) => {
  const db = getDb(c.env.DB);
  c.set("db", db);
  c.set("user", null);

  // Guests carry no session cookie: skip auth work entirely (keeps CPU low).
  if ((c.req.header("cookie") ?? "").includes("session_token")) {
    const auth = createAuth(c.env, db);
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    if (session) {
      let user = await db.query.users.findFirst({ where: eq(users.id, session.user.id) });
      // Demo accounts stop working the moment preview mode is switched off.
      if (user && isDemoEmail(user.email) && !demoOn(c.env)) user = undefined;
      if (user) user = await promoteBootstrapAdmin(c.env, db, user);
      if (user) await touchLastActive(db, user);
      c.set("user", user ?? null);
    }
  }
  await next();
});

/** Logged in and not blocked. `allowBlocked` lets /api/me tell a blocked user what happened. */
export const requireUser = (opts: { allowBlocked?: boolean } = {}) =>
  createMiddleware<AppEnv>(async (c, next) => {
    const user = c.get("user");
    if (!user) return fail(c, 401, "login_required", "Please log in with Google to continue.");
    if (user.deleteRequestedAt) {
      return fail(c, 403, "deleting", "Your data is being deleted, as you asked.");
    }
    if (user.status === "blocked" && !opts.allowBlocked) {
      return fail(c, 403, "blocked", "Your account is paused. Please use Contact Expert.");
    }
    await next();
  });

/** Admin role, read from D1 on this request. The UI hiding buttons is never relied on. */
export const requireAdmin = createMiddleware<AppEnv>(async (c, next) => {
  const user = c.get("user");
  if (!user) return fail(c, 401, "login_required", "Please log in with Google to continue.");
  if (user.role !== "admin" || user.status !== "active") {
    return fail(c, 403, "admin_only", "This page is for Vivaha staff only.");
  }
  await next();
});

/** If the bootstrap admin signed up before the secret was set, promote them now, with an audit row. */
async function promoteBootstrapAdmin(env: AppEnv["Bindings"], db: AppEnv["Variables"]["db"], user: UserRow) {
  if (user.role === "admin" || !isBootstrapAdmin(env, user.email, user.emailVerified)) return user;
  await db.batch([
    db.update(users).set({ role: "admin" }).where(eq(users.id, user.id)),
    auditQuery(db, {
      actorId: "system",
      action: "bootstrap_admin",
      entity: "user",
      entityId: user.id,
      before: { role: user.role },
      after: { role: "admin" },
    }),
  ]);
  return { ...user, role: "admin" as const };
}

/** At most one write per user per hour, to stay far inside D1's free write limit. */
async function touchLastActive(db: AppEnv["Variables"]["db"], user: UserRow) {
  const now = Date.now();
  if (user.lastActiveAt && now - user.lastActiveAt.getTime() < HOUR) return;
  await db.update(users).set({ lastActiveAt: new Date(now) }).where(eq(users.id, user.id));
}
