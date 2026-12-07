import { desc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { ulid } from "ulidx";
import { z } from "zod";
import { images, learnArticles, services, vendors } from "../../db/schema";
import { auditQuery } from "../../lib/audit";
import { readBody } from "../../lib/body";
import { fail } from "../../lib/errors";
import { activeStore, deleteImage, putImage } from "../../lib/imagestore";
import type { AppEnv } from "../../types";

/** Images are compressed in the browser before upload; the Worker only checks and stores them. */
export const MAX_IMAGE_BYTES = 1_500_000;

/** Check the file's first bytes, not just the name or the type the browser claims. */
export function sniffImage(b: Uint8Array): { ext: string; type: string } | null {
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: "jpg", type: "image/jpeg" };
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { ext: "png", type: "image/png" };
  if (String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP") return { ext: "webp", type: "image/webp" };
  return null;
}

const articleBody = z
  .object({
    title: z.string().trim().min(1).max(120),
    intro: z.string().trim().min(1).max(1000),
    priceRange: z.string().trim().max(120).nullable().optional(),
    steps: z.array(z.string().trim().min(1).max(200)).max(12),
    faq: z.array(z.object({ q: z.string().trim().min(1).max(200), a: z.string().trim().min(1).max(600) })).max(12),
    imageIds: z.array(z.string().max(64)).max(12).optional(),
    published: z.boolean(),
  })
  .strict();

export const adminContentRoutes = new Hono<AppEnv>()
  /** Image library, newest first. */
  .get("/images", async (c) => {
    const rows = await c.get("db").select().from(images).orderBy(desc(images.id)).limit(300);
    return c.json({ images: rows.map((i) => ({ ...i, url: `/api/images/${i.id}` })) });
  })

  /** The article as stored (published or not), for the editor. */
  .get("/learn/:slug", async (c) => {
    const db = c.get("db");
    const svc = await db.query.services.findFirst({ where: eq(services.slug, c.req.param("slug")) });
    if (!svc) return fail(c, 404, "not_found", "No such service.");
    const a = await db.query.learnArticles.findFirst({ where: eq(learnArticles.serviceId, svc.id) });
    return c.json({
      service: { id: svc.id, slug: svc.slug, name: svc.name },
      article: a
        ? { title: a.title, intro: a.intro, priceRange: a.priceRange, steps: JSON.parse(a.stepsJson) as string[], faq: JSON.parse(a.faqJson) as unknown[], imageIds: JSON.parse(a.imageIdsJson) as string[], published: a.published }
        : null,
    });
  })

  .post("/images", async (c) => {
    if (!activeStore(c.env)) {
      return fail(c, 503, "storage_off", "Photo storage is not set up yet. Add the Cloudinary key (or turn on R2) and run the deploy again.");
    }
    const form = await c.req.formData().catch(() => null);
    const file = form?.get("file");
    if (!form || !(file instanceof File)) return fail(c, 400, "no_file", "Choose an image to upload.");
    if (file.size > MAX_IMAGE_BYTES) return fail(c, 400, "too_big", "Images must be under 1.5 MB. The admin page shrinks them before upload.");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const kind = sniffImage(bytes);
    if (!kind) return fail(c, 400, "bad_type", "Only JPEG, PNG or WebP images.");

    const db = c.get("db");
    const admin = c.get("user")!;
    const serviceId = (form.get("serviceId") as string | null) || null;
    const vendorId = (form.get("vendorId") as string | null) || null;
    if (serviceId && !(await db.query.services.findFirst({ where: eq(services.id, serviceId) }))) return fail(c, 400, "bad_service", "Unknown service.");
    if (vendorId && !(await db.query.vendors.findFirst({ where: eq(vendors.id, vendorId) }))) return fail(c, 400, "bad_vendor", "Unknown vendor.");

    const id = ulid();
    let r2Key: string;
    try {
      r2Key = await putImage(c.env, id, bytes, kind);
    } catch (e) {
      console.error(JSON.stringify({ at: "admin.image_upload", msg: (e as Error).message }));
      return fail(c, 503, "upload_failed", "The photo could not be saved. Please try again in a minute.");
    }
    const meta = {
      caption: ((form.get("caption") as string | null) ?? "").slice(0, 200) || null,
      license: ((form.get("license") as string | null) ?? "").slice(0, 200) || null,
      isDemo: form.get("isDemo") === "true",
    };
    await db.batch([
      db.insert(images).values({ id, r2Key, serviceId, vendorId, ...meta }),
      auditQuery(db, { actorId: admin.id, action: "image_add", entity: "image", entityId: id, after: { r2Key, serviceId, vendorId, ...meta } }),
    ]);
    return c.json({ image: { id, url: `/api/images/${id}` } }, 201);
  })

  .delete("/images/:id", async (c) => {
    const db = c.get("db");
    const admin = c.get("user")!;
    const img = await db.query.images.findFirst({ where: eq(images.id, c.req.param("id")) });
    if (!img) return fail(c, 404, "not_found", "No such image.");
    await db.batch([
      db.delete(images).where(eq(images.id, img.id)),
      auditQuery(db, { actorId: admin.id, action: "image_delete", entity: "image", entityId: img.id, before: img }),
    ]);
    await deleteImage(c.env, img.r2Key);
    return c.json({ ok: true });
  })

  /** Create or replace the Learn article of one service. */
  .put("/learn/:slug", async (c) => {
    const b = await readBody(c, articleBody);
    if (!b) return fail(c, 400, "bad_request", "Please check the article fields.");
    const db = c.get("db");
    const admin = c.get("user")!;
    const svc = await db.query.services.findFirst({ where: eq(services.slug, c.req.param("slug")) });
    if (!svc) return fail(c, 404, "not_found", "No such service.");
    const values = {
      title: b.title,
      intro: b.intro,
      priceRange: b.priceRange ?? null,
      stepsJson: JSON.stringify(b.steps),
      faqJson: JSON.stringify(b.faq),
      imageIdsJson: JSON.stringify(b.imageIds ?? []),
      published: b.published,
    };
    const before = await db.query.learnArticles.findFirst({ where: eq(learnArticles.serviceId, svc.id) });
    await db.batch([
      db.insert(learnArticles).values({ serviceId: svc.id, ...values }).onConflictDoUpdate({ target: learnArticles.serviceId, set: values }),
      auditQuery(db, { actorId: admin.id, action: "learn_edit", entity: "learn_article", entityId: svc.slug, before: before ?? undefined, after: values }),
    ]);
    return c.json({ ok: true });
  });
