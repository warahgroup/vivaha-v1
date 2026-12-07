import { and, eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { FACT_DEFINITIONS, type FactKey } from "@vivaha/shared";
import { requireUser } from "../auth/middleware";
import { adminAlerts, memoryFactChanges, memoryFacts, services } from "../db/schema";
import { readBody } from "../lib/body";
import { fail } from "../lib/errors";
import type { AppEnv } from "../types";
import { getOwnWedding } from "./wedding";

/**
 * "My wedding details": a read-only view of what Vivaha remembers, so the user
 * can trust it, with a "This is wrong" button per item. Blocked facts are hidden.
 */
export const memoryRoutes = new Hono<AppEnv>()
  .use("*", requireUser())

  .get("/", async (c) => {
    const db = c.get("db");
    const wedding = await getOwnWedding(db, c.get("user")!.id);
    if (!wedding) return c.json({ groups: [] });
    const [facts, svc] = await Promise.all([
      db
        .select()
        .from(memoryFacts)
        .where(and(eq(memoryFacts.weddingId, wedding.id), inArray(memoryFacts.status, ["active", "flagged"]))),
      db.select({ slug: services.slug, name: services.name, sort: services.sort }).from(services),
    ]);
    const svcName = new Map(svc.map((s) => [s.slug, s]));
    const groups = new Map<string, { scope: string; title: string; sort: number; items: unknown[] }>();
    for (const f of facts) {
      const title = f.scope === "wedding" ? "Your wedding" : (svcName.get(f.scope)?.name ?? f.scope);
      const sort = f.scope === "wedding" ? 0 : (svcName.get(f.scope)?.sort ?? 999);
      if (!groups.has(f.scope)) groups.set(f.scope, { scope: f.scope, title, sort, items: [] });
      groups.get(f.scope)!.items.push({
        id: f.id,
        label: (FACT_DEFINITIONS as Record<string, { label: string }>)[f.key as FactKey]?.label ?? f.key,
        value: JSON.parse(f.valueJson) as unknown,
        flagged: f.status === "flagged",
        updatedAt: f.updatedAt.toISOString(),
      });
    }
    return c.json({ groups: [...groups.values()].sort((a, b) => a.sort - b.sort) });
  })

  /** "This is wrong": hide it from the AI at once and ask staff to check. */
  .post("/:factId/flag", async (c) => {
    const body = (await readBody(c, z.object({ note: z.string().trim().max(300).optional() }).strict())) ?? {};
    const db = c.get("db");
    const user = c.get("user")!;
    const wedding = await getOwnWedding(db, user.id);
    const fact = wedding
      ? await db.query.memoryFacts.findFirst({
          where: and(eq(memoryFacts.id, c.req.param("factId")), eq(memoryFacts.weddingId, wedding.id)),
        })
      : undefined;
    if (!fact || fact.status === "blocked") return fail(c, 404, "not_found", "We could not find that detail.");
    if (fact.status === "flagged") return c.json({ ok: true, message: "Thanks. Vivaha staff will check this." });

    await db.batch([
      db.update(memoryFacts).set({ status: "flagged" }).where(eq(memoryFacts.id, fact.id)),
      db.insert(memoryFactChanges).values({
        factId: fact.id,
        weddingId: fact.weddingId,
        oldStatus: fact.status,
        newStatus: "flagged",
        actorType: "user",
        actorId: user.id,
        reason: body.note ?? null,
      }),
      db.insert(adminAlerts).values({
        type: "wrong_fact_flag",
        weddingId: fact.weddingId,
        refId: fact.id,
        detail: `User says "${fact.key}" is wrong${body.note ? `: ${body.note}` : ""}`,
      }),
    ]);
    return c.json({ ok: true, message: "Thanks. Vivaha will stop using this and staff will check it." });
  });
