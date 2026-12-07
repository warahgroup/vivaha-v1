import { Hono } from "hono";
import { requireAdmin } from "../auth/middleware";
import type { AppEnv } from "../types";

/** Every /api/admin route sits behind requireAdmin. Screens are added in step 6. */
export const adminRoutes = new Hono<AppEnv>()
  .use("*", requireAdmin)
  .get("/ping", (c) => c.json({ ok: true, admin: c.get("user")!.email }));
