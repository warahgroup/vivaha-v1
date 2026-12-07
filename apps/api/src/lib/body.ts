import type { Context } from "hono";
import type { z } from "zod";

/** Parse a JSON body with a zod schema. Returns null on any problem (caller answers 400). */
export async function readBody<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T> | null> {
  const raw = await c.req.json().catch(() => undefined);
  const r = schema.safeParse(raw);
  return r.success ? r.data : null;
}
