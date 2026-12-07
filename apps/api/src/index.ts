import { Hono } from "hono";
import { sql } from "drizzle-orm";
import type { Env } from "./env";
import { getDb } from "./db/client";

const app = new Hono<{ Bindings: Env }>();

/** Health check: proves the Worker runs and the database answers. */
app.get("/api/health", async (c) => {
  const db = getDb(c.env.DB);
  const row = await db.get<{ ok: number }>(sql`select 1 as ok`);
  return c.json({ ok: row?.ok === 1, env: c.env.APP_ENV });
});

app.notFound((c) => c.json({ error: "not_found" }, 404));

app.onError((err, c) => {
  // One structured line per failure; never log message text or personal data.
  console.error(JSON.stringify({ at: "api", route: c.req.path, error: err.name, msg: err.message }));
  return c.json({ error: "server_error" }, 500);
});

export default app;
