import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { images } from "../db/schema";
import { fail } from "../lib/errors";
import type { AppEnv } from "../types";

/** Serve a sample image. Images are vendor samples and Learn pictures: public by design. */
export const imageRoutes = new Hono<AppEnv>().get("/:id", async (c) => {
  const row = await c.get("db").query.images.findFirst({ where: eq(images.id, c.req.param("id")) });
  if (!row) return fail(c, 404, "not_found", "Image not found.");
  const obj = c.env.IMAGES ? await c.env.IMAGES.get(row.r2Key) : null;
  if (!obj) return fail(c, 404, "not_found", "Image not found.");
  return new Response(obj.body, {
    headers: {
      "content-type": obj.httpMetadata?.contentType ?? "application/octet-stream",
      "cache-control": "public, max-age=86400",
      "x-content-type-options": "nosniff",
    },
  });
});
