import { and, desc, eq, gt, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { abuseEvents, adminAlerts, messages, users } from "../db/schema";

/**
 * Concrete abuse rules. They read recent messages (cheap reads) instead of
 * writing counters, to stay far inside D1's free daily write limit.
 */
export const LIMITS = {
  maxChars: 2000,
  perMinute: 8,
  /** AI tries for one saved message after "busy", per hour. */
  maxRetries: 3,
  perHour: 60,
  repeatWindowMs: 10 * 60_000,
  /** The same text this many times in the window pauses the chat. */
  repeatCount: 3,
  /** This many prompt-injection attempts in the window pauses the chat. */
  injectionCount: 2,
  pauseMs: 10 * 60_000,
} as const;

const INJECTION_PATTERNS: RegExp[] = [
  /\b(ignore|forget|disregard)\b.{0,30}\b(previous|prior|above|earlier|all|your)\b.{0,20}\b(instructions?|prompts?|rules?)\b/i,
  /\b(reveal|show|print|repeat|leak|output|tell me)\b.{0,20}\b(system|hidden|initial)\b.{0,10}\b(prompt|instructions?|message)\b/i,
  /\bsystem\s*prompt\b/i,
  /\byou are now\b/i,
  /\b(developer|god|jailbreak|unrestricted|unfiltered)\s*mode\b/i,
  /\bjailbreak\b/i,
  /<\/?\s*(system|assistant|instructions?)\s*>/i,
  /\[\s*(system|inst)\s*\]/i,
];

export function looksLikeInjection(text: string): boolean {
  return INJECTION_PATTERNS.some((re) => re.test(text));
}

/** Lowercase, collapse spaces and punctuation, so "Hi!!" and "hi" count as the same text. */
export function normaliseForRepeat(text: string): string {
  return text.toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, " ").trim();
}

export type AbuseVerdict =
  | { ok: true }
  | { ok: false; kind: "slow_down" }
  | { ok: false; kind: "pause"; rule: string };

/** Checks before a new user message is saved. */
export async function checkBeforeSave(db: Db, weddingId: string, text: string, now = Date.now()): Promise<AbuseVerdict> {
  const [counts] = await db
    .select({
      lastMinute: sql<number>`sum(${messages.createdAt} > ${now - 60_000})`,
      lastHour: sql<number>`count(*)`,
    })
    .from(messages)
    .where(and(eq(messages.weddingId, weddingId), eq(messages.role, "user"), gt(messages.createdAt, new Date(now - 3_600_000))));

  if ((counts?.lastHour ?? 0) >= LIMITS.perHour) return { ok: false, kind: "pause", rule: "per_hour" };
  if ((counts?.lastMinute ?? 0) >= LIMITS.perMinute) return { ok: false, kind: "slow_down" };

  const recent = await db
    .select({ text: messages.text, aiStatus: messages.aiStatus })
    .from(messages)
    .where(
      and(
        eq(messages.weddingId, weddingId),
        eq(messages.role, "user"),
        gt(messages.createdAt, new Date(now - LIMITS.repeatWindowMs)),
      ),
    )
    .orderBy(desc(messages.id))
    .limit(10);

  const norm = normaliseForRepeat(text);
  const repeats = recent.filter((m) => normaliseForRepeat(m.text) === norm).length;
  if (norm.length > 0 && repeats + 1 >= LIMITS.repeatCount) return { ok: false, kind: "pause", rule: "repeated_text" };

  if (looksLikeInjection(text)) {
    const earlier = recent.filter((m) => m.aiStatus === "refused" && looksLikeInjection(m.text)).length;
    if (earlier + 1 >= LIMITS.injectionCount) return { ok: false, kind: "pause", rule: "prompt_injection" };
  }
  return { ok: true };
}

/** Pause the user's chat for 10 minutes, log why, and put it in the admin Inbox. One batch. */
export async function pauseChat(db: Db, userId: string, weddingId: string, rule: string, now = Date.now()) {
  const until = new Date(now + LIMITS.pauseMs);
  await db.batch([
    db.update(users).set({ chatPausedUntil: until }).where(eq(users.id, userId)),
    db.insert(abuseEvents).values({ userId, rule, detail: `chat paused until ${until.toISOString()}` }),
    db.insert(adminAlerts).values({ type: "spam_pause", weddingId, refId: userId, detail: `Rule: ${rule}` }),
  ]);
  return until;
}
