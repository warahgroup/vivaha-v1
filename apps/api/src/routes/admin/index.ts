import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { SERVICE_STATUSES, SERVICE_STATUS_LABELS } from "@vivaha/shared";
import { requireAdmin } from "../../auth/middleware";
import { notifications, services, weddingServices, weddings } from "../../db/schema";
import { auditQuery } from "../../lib/audit";
import { fail } from "../../lib/errors";
import type { AppEnv } from "../../types";
import { adminCustomerRoutes } from "./customers";
import { adminManageRoutes } from "./manage";
import { adminVendorRoutes } from "./vendors";
import { adminContentRoutes } from "./content";

/** Every /api/admin route sits behind requireAdmin. More screens are added in step 6. */
export const adminRoutes = new Hono<AppEnv>()
  .use("*", requireAdmin)
  .get("/ping", (c) => c.json({ ok: true, admin: c.get("user")!.email }))
  .route("/", adminCustomerRoutes)
  .route("/", adminManageRoutes)
  .route("/", adminVendorRoutes)
  .route("/", adminContentRoutes)

  /** Change a service status. Only admins can; the user gets a notification. */
  .patch("/weddings/:weddingId/services/:slug", async (c) => {
    const body = z
      .object({ status: z.enum(SERVICE_STATUSES) })
      .strict()
      .safeParse(await c.req.json().catch(() => null));
    if (!body.success) return fail(c, 400, "bad_status", "Pick one of: " + SERVICE_STATUSES.join(", "));

    const db = c.get("db");
    const admin = c.get("user")!;
    const { weddingId, slug } = c.req.param();
    const row = await db
      .select({ id: weddingServices.id, status: weddingServices.status, name: services.name, ownerUserId: weddings.ownerUserId })
      .from(weddingServices)
      .innerJoin(services, eq(services.id, weddingServices.serviceId))
      .innerJoin(weddings, eq(weddings.id, weddingServices.weddingId))
      .where(and(eq(weddingServices.weddingId, weddingId), eq(services.slug, slug)))
      .get();
    if (!row) return fail(c, 404, "not_found", "No such wedding or service.");
    if (row.status === body.data.status) return c.json({ status: row.status, changed: false });

    const label = SERVICE_STATUS_LABELS[body.data.status].label;
    await db.batch([
      db
        .update(weddingServices)
        .set({ status: body.data.status, statusChangedBy: admin.id })
        .where(eq(weddingServices.id, row.id)),
      db.insert(notifications).values({
        userId: row.ownerUserId,
        type: "service_status",
        title: `${row.name}: ${label}`,
        body: SERVICE_STATUS_LABELS[body.data.status].hint,
        link: `/services/${slug}`,
      }),
      auditQuery(db, {
        actorId: admin.id,
        action: "service_status",
        entity: "wedding_service",
        entityId: row.id,
        before: { status: row.status },
        after: { status: body.data.status },
      }),
    ]);
    return c.json({ status: body.data.status, changed: true });
  });
