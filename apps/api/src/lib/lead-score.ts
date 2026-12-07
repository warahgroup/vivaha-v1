import { and, count, eq, isNotNull } from "drizzle-orm";
import type { Db } from "../db/client";
import { abuseEvents, memoryFacts, messages, users, weddings } from "../db/schema";

/**
 * A soft 0-100 score that only helps staff decide whom to call first.
 * It never hides anything from the user and is not an honesty check.
 *   engagement  up to 30: user messages sent
 *   seriousness up to 40: date, guests, budget, venue known; phone given
 *   spam        minus 30: any abuse event
 */
export async function leadScore(db: Db, weddingId: string, userId: string): Promise<number> {
  const [[msgs], wedding, user, factRows, [abuse]] = await Promise.all([
    db.select({ n: count() }).from(messages).where(and(eq(messages.weddingId, weddingId), eq(messages.role, "user"))),
    db.query.weddings.findFirst({ where: eq(weddings.id, weddingId) }),
    db.query.users.findFirst({ where: eq(users.id, userId) }),
    db.select({ key: memoryFacts.key }).from(memoryFacts).where(and(eq(memoryFacts.weddingId, weddingId), eq(memoryFacts.status, "active"), isNotNull(memoryFacts.valueJson))),
    db.select({ n: count() }).from(abuseEvents).where(eq(abuseEvents.userId, userId)),
  ]);
  const keys = new Set(factRows.map((f) => f.key));
  let score = Math.min(30, (msgs?.n ?? 0) * 2);
  if (wedding?.weddingDate || keys.has("wedding_date")) score += 10;
  if (wedding?.guestCount || keys.has("guest_count")) score += 8;
  if (wedding?.budgetBand || keys.has("budget")) score += 8;
  if (wedding?.venueText || keys.has("venue")) score += 6;
  if (user?.phone) score += 8;
  if ((abuse?.n ?? 0) > 0) score -= 30;
  return Math.max(0, Math.min(100, score));
}
