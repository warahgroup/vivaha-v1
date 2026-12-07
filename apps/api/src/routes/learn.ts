import { and, eq, inArray } from "drizzle-orm";
import { Hono } from "hono";
import { images, learnArticles, services } from "../db/schema";
import { fail } from "../lib/errors";
import type { AppEnv } from "../types";

type ImageInfo = { caption: string | null; credit: string | null };

function publicArticle(a: typeof learnArticles.$inferSelect, svc: { slug: string; name: string }, info: Map<string, ImageInfo> = new Map()) {
  const ids = (JSON.parse(a.imageIdsJson) as string[]).filter((id) => info.size === 0 || info.has(id));
  return {
    serviceSlug: svc.slug,
    serviceName: svc.name,
    title: a.title,
    intro: a.intro,
    priceRange: a.priceRange,
    steps: JSON.parse(a.stepsJson) as string[],
    faq: JSON.parse(a.faqJson) as { q: string; a: string }[],
    /** credit: photographer and licence, shown under the photos (free licences need it). */
    images: ids.map((id) => ({ id, url: `/api/images/${id}`, caption: info.get(id)?.caption ?? null, credit: info.get(id)?.credit ?? null })),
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
    // One cover photo per guide (the first one), with its credit: free licences need it shown.
    const firstIds = rows.map((r) => (JSON.parse(r.a.imageIdsJson) as string[])[0]).filter((x): x is string => Boolean(x));
    const credits = new Map<string, string | null>();
    if (firstIds.length) {
      const imgs = await c.get("db").select({ id: images.id, credit: images.license }).from(images).where(inArray(images.id, firstIds.slice(0, 50)));
      for (const i of imgs) credits.set(i.id, i.credit);
    }
    return c.json({
      articles: rows.map((r) => {
        const cover = (JSON.parse(r.a.imageIdsJson) as string[])[0];
        const ok = cover && credits.has(cover);
        return {
          serviceSlug: r.slug,
          serviceName: r.name,
          title: r.a.title,
          intro: r.a.intro,
          cover: ok ? { url: `/api/images/${cover}`, credit: credits.get(cover) ?? null } : null,
        };
      }),
    });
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
    const ids = JSON.parse(row.a.imageIdsJson) as string[];
    const info = new Map<string, ImageInfo>();
    if (ids.length) {
      const rows = await c.get("db").select({ id: images.id, caption: images.caption, credit: images.license }).from(images).where(inArray(images.id, ids.slice(0, 50)));
      for (const r of rows) info.set(r.id, { caption: r.caption, credit: r.credit });
    }
    return c.json({ article: publicArticle(row.a, { slug: row.slug, name: row.name }, info) });
  });
