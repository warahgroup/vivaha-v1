import type { Context } from "hono";

/** Every error the API returns has this shape: a stable code for the app, and plain words for people. */
export function fail(c: Context, status: 400 | 401 | 403 | 404 | 409 | 429 | 500 | 503, code: string, message: string) {
  return c.json({ error: code, message }, status);
}
