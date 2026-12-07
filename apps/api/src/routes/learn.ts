import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { learnArticles, services } from "../db/schema";
import { fail } from "../lib/errors";
import type { AppEnv } from "../types";

function publicArticle(a: typeof learnArticles.$inferSelect, svc: { slug: string; name: string }) {
  return {
    serviceSlug: svc.slug,
    serviceName: svc.name,
    title: a.title,
    intro: a.intro,
    priceRange: a.priceRange,
    steps: JSON.parse(a.stepsJson) as string[],
    faq: JSON.parse(a.faqJson) as { q: string; a: string }[],
    images: (JSON.parse(a.imageIdsJson) as string[]).map((id) => ({ id, url: `/api/images/${id}` })),
    /** Where the "Open chat" button goes. */
    chatKey: `service:${svc.slug}`,
  };
}

/** Learn is open to guests (try before login). Only published articles. */
export const learnRoutes = new Hono<AppEnv>()
  .get("/", async (c) => {
    const rows = await c
      .get("db")
      .select({ a: learnArticles, slug: services.slug, name: services.name })
      .from(learnArticles)
      .innerJoin(services, eq(services.id, learnArticles.serviceId))
      .where(and(eq(learnArticles.published, true), eq(services.active, true)))
      .orderBy(services.sort);
    return c.json({ articles: rows.map((r) => ({ serviceSlug: r.slug, serviceName: r.name, title: r.a.title, intro: r.a.intro })) });
  })
  .get("/:slug", async (c) => {
    const row = await c
      .get("db")
      .select({ a: learnArticles, slug: services.slug, name: services.name })
      .from(learnArticles)
      .innerJoin(services, eq(services.id, learnArticles.serviceId))
      .where(and(eq(services.slug, c.req.param("slug")), eq(learnArticles.published, true), eq(services.active, true)))
      .get();
    if (!row) return fail(c, 404, "not_found", "No guide for this service yet.");
    return c.json({ article: publicArticle(row.a, { slug: row.slug, name: row.name }) });
  });
