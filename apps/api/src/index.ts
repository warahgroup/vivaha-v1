import { sql } from "drizzle-orm";
import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import { createAuth } from "./auth/auth";
import { loadUser } from "./auth/middleware";
import { ConfigError } from "./env";
import { handleCron } from "./jobs/cron";
import { fail } from "./lib/errors";
import { takeToken, WRITE_LIMIT_ADMIN, WRITE_LIMIT_USER } from "./lib/ratelimit";
import { adminRoutes } from "./routes/admin/index";
import { chatRoutes } from "./routes/chats";
import { dashboardRoutes } from "./routes/dashboard";
import { memoryRoutes } from "./routes/memory";
import { meRoutes } from "./routes/me";
import { serviceRoutes } from "./routes/services";
import { contactRoutes } from "./routes/contacts";
import { imageRoutes } from "./routes/images";
import { learnRoutes } from "./routes/learn";
import { notificationRoutes } from "./routes/notifications";
import { planRoutes } from "./routes/plan";
import { shareRoutes } from "./routes/share";
import { internalRoutes } from "./routes/internal";
import { weddingRoutes } from "./routes/wedding";
import { demoOn } from "./demo/mode";
import { activeStore } from "./lib/imagestore";
import { demoRoutes } from "./demo/routes";
import type { AppEnv } from "./types";

const app = new Hono<AppEnv>();

app.use("*", secureHeaders());

/**
 * Cross-site write protection for our own routes: a browser always sends Origin
 * on POST/PATCH/DELETE, and it must be our web app. (Better Auth checks its own.)
 */
app.use("/api/*", async (c, next) => {
  if (c.req.method !== "GET" && c.req.method !== "HEAD" && !c.req.path.startsWith("/api/auth/")) {
    const origin = c.req.header("origin");
    if (origin && origin !== c.env.WEB_ORIGIN && origin !== new URL(c.env.BETTER_AUTH_URL).origin) {
      return fail(c, 403, "bad_origin", "This request came from another website and was blocked.");
    }
  }
  await next();
});

app.use("/api/*", loadUser);

/**
 * Per-person write limit on every API write (not login, not internal hooks), so one
 * script cannot use up D1's free daily writes for everyone. Staff get more room.
 */
app.use("/api/*", async (c, next) => {
  const user = c.get("user");
  const m = c.req.method;
  if (user && m !== "GET" && m !== "HEAD" && m !== "OPTIONS" && !c.req.path.startsWith("/api/auth/") && !c.req.path.startsWith("/api/internal/")) {
    const limit = user.role === "admin" ? WRITE_LIMIT_ADMIN : WRITE_LIMIT_USER;
    if (!(await takeToken(c.get("db"), `w:${user.id}`, 60_000, limit))) {
      return fail(c, 429, "slow_down", "You are doing that very fast. Please wait a minute and try again.");
    }
  }
  await next();
});

/** Google login, logout and session endpoints. */
app.on(["GET", "POST"], "/api/auth/*", (c) => createAuth(c.env, c.get("db")).handler(c.req.raw));

/** Health check: proves the Worker runs and the database answers. */
app.get("/api/health", async (c) => {
  const row = await c.get("db").get<{ ok: number }>(sql`select 1 as ok`);
  return c.json({ ok: row?.ok === 1, env: c.env.APP_ENV });
});

app.route("/api/me", meRoutes);
app.route("/api/wedding", weddingRoutes);
app.route("/api/dashboard", dashboardRoutes);
app.route("/api/chats", chatRoutes);
app.route("/api/memory", memoryRoutes);
app.route("/api/plan", planRoutes);
app.route("/api/learn", learnRoutes);
app.route("/api/contacts", contactRoutes);
app.route("/api/notifications", notificationRoutes);
app.route("/api/share", shareRoutes);
app.route("/api/images", imageRoutes);
app.route("/api/internal", internalRoutes);
app.route("/api/demo", demoRoutes);
/** Public settings the web app needs: push key and the Turnstile site key (both public by design). */
app.get("/api/config", (c) =>
  c.json({
    vapidPublicKey: c.env.VAPID_PUBLIC_KEY ?? null,
    turnstileSiteKey: c.env.TURNSTILE_SITE_KEY || null,
    photosEnabled: activeStore(c.env) !== null,
    demoMode: demoOn(c.env),
  }),
);
app.route("/api", serviceRoutes);
app.route("/api/admin", adminRoutes);

app.notFound((c) => fail(c, 404, "not_found", "This page does not exist."));

app.onError((err, c) => {
  // One structured line per failure; never log message text or personal data.
  console.error(JSON.stringify({ at: "api", route: c.req.path, error: err.name, msg: err.message }));
  if (err instanceof ConfigError) return fail(c, 503, "not_configured", "Vivaha is being set up. Please try again later.");
  return fail(c, 500, "server_error", "Something went wrong on our side. Please try again.");
});

export default {
  fetch: app.fetch,
  scheduled(event, env, ctx) {
    ctx.waitUntil(handleCron(event.cron, env));
  },
} satisfies ExportedHandler<AppEnv["Bindings"]>;
