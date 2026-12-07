import { and, desc, eq, lt, sql } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { checkBeforeSave, LIMITS, looksLikeInjection, pauseChat } from "../abuse/rules";
import { getAi } from "../ai";
import { AiBusyError } from "../ai/provider";
import { requireUser } from "../auth/middleware";
import { buildContext } from "../chat/context";
import { CANNED, scrubReply } from "../chat/prompt";
import { loadVendorCards, messageVendorIds, splitSwitchTag, takeSwitchTag, takeVendorTags, type VendorCard } from "../chat/vendorCards";
import type { Db } from "../db/client";
import { adminAlerts, chats, messages, services } from "../db/schema";
import { fail } from "../lib/errors";
import { takeToken } from "../lib/ratelimit";
import { demoOn } from "../demo/mode";
import { scheduleExtraction } from "../memory/extract";
import type { AppEnv } from "../types";
import { getOwnWedding } from "./wedding";

/** Longest a family waits for a reply, across every provider fallback. */
export const AI_REPLY_BUDGET_MS = 25_000;

type MessageRow = typeof messages.$inferSelect;
type ChatRow = typeof chats.$inferSelect;

export function publicMessage(m: MessageRow, cards?: Map<string, VendorCard>) {
  const vendorCards = cards ? messageVendorIds(m.vendorIdsJson).flatMap((id) => cards.get(id) ?? []) : [];
  const sw = m.role === "assistant" ? splitSwitchTag(m.text) : { text: m.text, switchTo: null };
  return {
    id: m.id,
    role: m.role,
    text: sw.text,
    ...(sw.switchTo ? { switchTo: sw.switchTo } : {}),
    status: m.aiStatus,
    createdAt: m.createdAt.toISOString(),
    // The family's own id for the message: lets the app retry an unanswered one after a refresh.
    ...(m.role === "user" && m.clientMsgId ? { clientMsgId: m.clientMsgId } : {}),
    ...(vendorCards.length ? { vendors: vendorCards } : {}),
  };
}

/** Load the vendor cards that a set of messages shows (one query for all). */
async function cardsFor(db: Db, rows: MessageRow[], includeDemo = false) {
  return loadVendorCards(db, rows.flatMap((m) => messageVendorIds(m.vendorIdsJson)), { includeDemo });
}

/** "assistant" or "service:<slug>" for an active service. */
async function resolveChatKey(db: Db, chatKey: string) {
  if (chatKey === "assistant") return { ok: true as const, service: null };
  const m = /^service:([a-z][a-z0-9_]{1,39})$/.exec(chatKey);
  if (!m) return { ok: false as const };
  const svc = await db.query.services.findFirst({ where: and(eq(services.slug, m[1]!), eq(services.active, true)) });
  return svc ? { ok: true as const, service: svc } : { ok: false as const };
}

async function ensureChat(db: Db, weddingId: string, chatKey: string, serviceId: string | null): Promise<ChatRow> {
  await db
    .insert(chats)
    .values({ weddingId, chatKey, kind: serviceId ? "service" : "assistant", serviceId })
    .onConflictDoNothing();
  return (await db.query.chats.findFirst({ where: and(eq(chats.weddingId, weddingId), eq(chats.chatKey, chatKey)) }))!;
}

const sendBody = z
  .object({
    /** Made by the app for each message; resending it is safe (retry after "busy"). */
    clientMsgId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
    text: z.string(),
  })
  .strict();

/** 5 AI failures in 10 minutes raises one admin alert (not one per failure). */
async function maybeAlertAiFailure(db: Db) {
  const since = new Date(Date.now() - 10 * 60_000);
  const [row] = await db
    .select({ n: sql<number>`count(*)` })
    .from(messages)
    .where(and(eq(messages.aiStatus, "failed"), sql`${messages.createdAt} > ${since.getTime()}`));
  if ((row?.n ?? 0) < 5) return;
  const open = await db.query.adminAlerts.findFirst({
    where: and(eq(adminAlerts.type, "ai_failure"), eq(adminAlerts.status, "open")),
  });
  if (!open) await db.insert(adminAlerts).values({ type: "ai_failure", detail: `${row!.n} AI replies failed in 10 minutes` });
}

export const chatRoutes = new Hono<AppEnv>()
  .use("*", requireUser())

  /** All chats of the wedding: the main one first, then one per service (made on first use). */
  .get("/", async (c) => {
    const db = c.get("db");
    const wedding = await getOwnWedding(db, c.get("user")!.id);
    if (!wedding) return fail(c, 409, "no_wedding", "Start planning first.");
    const [rows, svc] = await Promise.all([
      db.select().from(chats).where(eq(chats.weddingId, wedding.id)),
      db.select().from(services).where(eq(services.active, true)).orderBy(services.sort),
    ]);
    const byKey = new Map(rows.map((r) => [r.chatKey, r]));
    const item = (chatKey: string, title: string) => ({
      chatKey,
      title,
      lastMessageAt: byKey.get(chatKey)?.lastMessageAt?.toISOString() ?? null,
    });
    return c.json({
      chats: [item("assistant", "Vivaha Assistant"), ...svc.map((s) => item(`service:${s.slug}`, `${s.name} chat`))],
    });
  })

  /** Messages of one chat, newest page first. `before` = a message id for older pages. */
  .get("/:chatKey/messages", async (c) => {
    const db = c.get("db");
    const wedding = await getOwnWedding(db, c.get("user")!.id);
    if (!wedding) return fail(c, 409, "no_wedding", "Start planning first.");
    const chat = await db.query.chats.findFirst({
      where: and(eq(chats.weddingId, wedding.id), eq(chats.chatKey, c.req.param("chatKey"))),
    });
    if (!chat) return c.json({ messages: [], hasMore: false });
    const before = c.req.query("before");
    const rows = await db
      .select()
      .from(messages)
      .where(and(eq(messages.chatId, chat.id), before ? lt(messages.id, before) : sql`1 = 1`))
      .orderBy(desc(messages.id))
      .limit(31);
    const page = rows.slice(0, 30).reverse();
    const cards = await cardsFor(db, page, demoOn(c.env));
    return c.json({ messages: page.map((m) => publicMessage(m, cards)), hasMore: rows.length > 30 });
  })

  /**
   * Send a message. Order matters:
   *   checks -> save the user's message -> AI reply -> save reply -> memory extraction in the background.
   * The user's message is saved before the AI runs, so nothing is lost if the AI fails.
   */
  .post("/:chatKey/messages", async (c) => {
    const db = c.get("db");
    const user = c.get("user")!;
    const parsed = sendBody.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return fail(c, 400, "bad_request", "Please type a message and try again.");
    const text = parsed.data.text.trim();
    if (!text) return fail(c, 400, "empty", "Please type a message.");
    if (text.length > LIMITS.maxChars) return fail(c, 400, "too_long", `Please keep a message under ${LIMITS.maxChars} characters.`);

    if (!user.consentAt) return fail(c, 403, "consent_required", "Please accept the privacy terms to start chatting.");
    const wedding = await getOwnWedding(db, user.id);
    if (!wedding) return fail(c, 409, "no_wedding", "Start planning first.");
    if (wedding.archivedAt) {
      return fail(c, 403, "archived", "This wedding plan is archived. Please use Contact Expert if you need help.");
    }

    if (user.chatPausedUntil && user.chatPausedUntil.getTime() > Date.now()) {
      return c.json(
        { error: "paused", message: "Chat is paused for a few minutes. Please try again later.", until: user.chatPausedUntil.toISOString() },
        429,
      );
    }

    const key = await resolveChatKey(db, c.req.param("chatKey"));
    if (!key.ok) return fail(c, 404, "no_chat", "This chat does not exist.");
    const chat = await ensureChat(db, wedding.id, c.req.param("chatKey"), key.service?.id ?? null);

    // Same clientMsgId again = a retry. Never save the message twice.
    let userMsg = await db.query.messages.findFirst({
      where: and(eq(messages.chatId, chat.id), eq(messages.clientMsgId, parsed.data.clientMsgId)),
    });
    if (userMsg) {
      const reply = await db.query.messages.findFirst({ where: eq(messages.replyToId, userMsg.id) });
      if (reply) return c.json({ message: publicMessage(userMsg), reply: publicMessage(reply, await cardsFor(db, [reply], demoOn(c.env))) });
      if (userMsg.aiStatus === "refused") return fail(c, 409, "duplicate", "This message was already answered.");
      // No reply yet (AI was busy): try the AI again for the same message, but a retry
      // is an AI call too, so it counts against the per-minute limit and is capped per message.
      if (!(await takeToken(db, `retry:${userMsg.id}`, 3_600_000, LIMITS.maxRetries))) {
        return fail(c, 429, "too_many_retries", "Vivaha is still busy. Please wait a few minutes and send it again.");
      }
      if (!(await takeToken(db, `chat:${wedding.id}`, 60_000, LIMITS.perMinute))) {
        return fail(c, 429, "slow_down", "You are sending messages very fast. Please wait a moment.");
      }
    } else {
      // Atomic per-family counter: parallel sends cannot all pass a read-then-insert check.
      if (!(await takeToken(db, `chat:${wedding.id}`, 60_000, LIMITS.perMinute))) {
        return fail(c, 429, "slow_down", "You are sending messages very fast. Please wait a moment.");
      }
      const verdict = await checkBeforeSave(db, wedding.id, text);
      if (!verdict.ok && verdict.kind === "slow_down") {
        return fail(c, 429, "slow_down", "You are sending messages very fast. Please wait a moment.");
      }
      if (!verdict.ok) {
        const until = await pauseChat(db, user.id, wedding.id, verdict.rule);
        return c.json({ error: "paused", message: "Chat is paused for a few minutes. Please try again later.", until: until.toISOString() }, 429);
      }

      const injection = looksLikeInjection(text);
      [userMsg] = await db
        .insert(messages)
        .values({
          chatId: chat.id,
          weddingId: wedding.id,
          role: "user",
          text,
          clientMsgId: parsed.data.clientMsgId,
          aiStatus: injection ? "refused" : "pending",
          extractStatus: injection ? "skipped" : "pending",
        })
        .onConflictDoNothing()
        .returning();
      if (!userMsg) {
        // A parallel request with the same clientMsgId saved it first.
        return fail(c, 409, "duplicate", "This message is already being sent.");
      }

      if (injection) {
        const [reply] = await db.batch([
          db.insert(messages).values({ chatId: chat.id, weddingId: wedding.id, role: "assistant", text: CANNED.injection, replyToId: userMsg.id, aiStatus: "ok", extractStatus: "skipped" }).returning(),
          db.update(chats).set({ lastMessageAt: new Date() }).where(eq(chats.id, chat.id)),
        ]);
        return c.json({ message: publicMessage(userMsg), reply: publicMessage(reply[0]!) });
      }
    }

    // ---- AI reply ----
    const ctx = await buildContext(db, chat, key.service ? { slug: key.service.slug, name: key.service.name } : null, userMsg.id, {
      includeDemoVendors: demoOn(c.env),
    });
    let replyText: string;
    let status: "ok" | "refused" = "ok";
    let tokensIn = 0;
    let tokensOut = 0;
    let vendorIds: string[] = [];
    try {
      const out = await getAi(c.env).generate({
        system: ctx.system,
        messages: ctx.history,
        maxOutputTokens: 600,
        tier: "chat",
        // Fallbacks share one budget, so a family never waits close to a minute for "busy".
        deadline: Date.now() + AI_REPLY_BUDGET_MS,
      });
      tokensIn = out.tokensIn;
      tokensOut = out.tokensOut;
      if (out.blocked) {
        replyText = CANNED.blocked;
        status = "refused";
      } else {
        const tagged = takeVendorTags(takeSwitchTag(scrubReply(out.text), ctx.switchSlugs), ctx.vendorRefs);
        replyText = tagged.text || CANNED.blocked;
        vendorIds = tagged.vendorIds;
      }
    } catch (e) {
      const busy = e instanceof AiBusyError;
      await db.update(messages).set({ aiStatus: busy ? "busy" : "failed" }).where(eq(messages.id, userMsg.id));
      console.error(JSON.stringify({ at: "chat.ai", error: (e as Error).name, msg: (e as Error).message, messageId: userMsg.id }));
      if (!busy) c.executionCtx.waitUntil(maybeAlertAiFailure(db));
      return c.json(
        {
          error: "ai_busy",
          message: "Vivaha is busy, try again in a minute. Your message is saved.",
          messageId: userMsg.id,
          clientMsgId: parsed.data.clientMsgId,
        },
        503,
      );
    }

    const [inserted] = await db.batch([
      db
        .insert(messages)
        .values({
          chatId: chat.id,
          weddingId: wedding.id,
          role: "assistant",
          text: replyText,
          vendorIdsJson: vendorIds.length ? JSON.stringify(vendorIds) : null,
          replyToId: userMsg.id,
          aiStatus: "ok",
          extractStatus: "skipped",
          tokensIn,
          tokensOut,
        })
        .onConflictDoNothing()
        .returning(),
      db.update(messages).set({ aiStatus: status }).where(eq(messages.id, userMsg.id)),
      db.update(chats).set({ lastMessageAt: new Date() }).where(eq(chats.id, chat.id)),
    ]);
    // If a parallel retry already saved a reply, show that one: never two replies to one message.
    const reply = inserted[0] ?? (await db.query.messages.findFirst({ where: eq(messages.replyToId, userMsg.id) }))!;

    // Memory is updated after the reply, in the background. If it fails, the message
    // stays "pending" and the cron job retries it.
    if (status === "ok") c.executionCtx.waitUntil(scheduleExtraction(c.env, userMsg.id));

    return c.json({ message: publicMessage({ ...userMsg, aiStatus: status }), reply: publicMessage(reply, await cardsFor(db, [reply], demoOn(c.env))) });
  });
