import { sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { rateCounters } from "../db/schema";

/** API writes per person per minute (all non-GET routes). */
export const WRITE_LIMIT_USER = 60;
export const WRITE_LIMIT_ADMIN = 300;

/**
 * Atomic fixed-window counter. One D1 upsert that only counts while under the
 * limit, so parallel requests cannot all slip past a read-then-insert check.
 * Returns true when this hit is allowed.
 */
export async function takeToken(db: Db, key: string, windowMs: number, limit: number, now = Date.now()): Promise<boolean> {
  const windowStart = Math.floor(now / windowMs) * windowMs;
  const rows = await db
    .insert(rateCounters)
    .values({ key, windowStart, count: 1 })
    .onConflictDoUpdate({
      target: [rateCounters.key, rateCounters.windowStart],
      set: { count: sql`${rateCounters.count} + 1` },
      setWhere: sql`${rateCounters.count} < ${limit}`,
    })
    .returning({ count: rateCounters.count });
  return rows.length > 0 && rows[0]!.count <= limit;
}

/** Drop windows older than a day (cron). */
export async function pruneRateCounters(db: Db, now = Date.now()) {
  await db.delete(rateCounters).where(sql`${rateCounters.windowStart} < ${now - 86_400_000}`);
}
