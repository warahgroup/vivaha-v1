import { and, desc, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { LEAD_STATUS_FOR_USER, SERVICE_STATUS_LABELS } from "@vivaha/shared";
import type { Db } from "../db/client";
import { aiNotes, chats, leads, messages, services, vendors, weddingServices } from "../db/schema";
import { todayIST } from "../lib/dates";
import type { AiMessage } from "../ai/provider";
import { readFacts } from "../memory/store";
import { sharedQuotes } from "../routes/services";
import { buildSystem, languageNote, writingStyle } from "./prompt";

/** How many recent messages of this chat the AI sees, besides memory and the summary. */
export const RECENT_MESSAGES = 8;

type ChatRow = typeof chats.$inferSelect;

/**
 * Everything the AI gets for one reply: memory (layer B), the chat summary
 * (layer C) and the last few messages (layer A). Never the full history.
 */
export async function buildContext(
  db: Db,
  chat: ChatRow,
  service: { slug: string; name: string } | null,
  currentMsgId: string,
  opts: { includeDemoVendors?: boolean } = {},
) {
  const serviceSlug = service?.slug ?? null;
  const [facts, statusRows, notes, vendorRows, recent, svcRows] = await Promise.all([
    // Main chat: all scopes, so "I like traditional decoration" said in the Decoration chat is known here too.
    readFacts(db, chat.weddingId, serviceSlug ?? "*"),
    db
      .select({ name: services.name, status: weddingServices.status })
      .from(weddingServices)
      .innerJoin(services, eq(services.id, weddingServices.serviceId))
      .where(eq(weddingServices.weddingId, chat.weddingId))
      .orderBy(services.sort),
    db
      .select({ text: aiNotes.text })
      .from(aiNotes)
      .where(and(eq(aiNotes.weddingId, chat.weddingId), eq(aiNotes.active, true))),
    // Service chat: that service's vendors with details. Main chat: every active vendor, short, so the
    // family can ask "show me photographers" there too.
    db
      .select({ name: vendors.name, area: vendors.area, about: vendors.about, id: vendors.id, budgetRange: vendors.budgetRange, service: services.name })
      .from(vendors)
      .innerJoin(services, eq(services.id, vendors.serviceId))
      .where(and(chat.serviceId ? eq(vendors.serviceId, chat.serviceId) : eq(services.active, true), eq(vendors.active, true), opts.includeDemoVendors ? undefined : eq(vendors.isDemo, false)))
      .orderBy(services.sort, desc(vendors.ratingAvg), vendors.name)
      .limit(chat.serviceId ? 12 : 60),
    db
      .select({ id: messages.id, role: messages.role, text: messages.text })
      .from(messages)
      .where(
        and(
          eq(messages.chatId, chat.id),
          sql`${messages.id} <= ${currentMsgId}`,
          // Answered user messages, replies, and the message being answered now.
          or(eq(messages.role, "assistant"), eq(messages.aiStatus, "ok"), eq(messages.id, currentMsgId)),
          chat.summaryUptoMsgId ? sql`${messages.id} > ${chat.summaryUptoMsgId}` : sql`1 = 1`,
        ),
      )
      .orderBy(desc(messages.id))
      .limit(RECENT_MESSAGES + 1),
    db.select({ name: services.name, slug: services.slug }).from(services).where(eq(services.active, true)).orderBy(services.sort),
  ]);

  // Notes about the vendors shown, so staff advice ("only weekdays") reaches the AI.
  const vendorNotes = vendorRows.length
    ? await db
        .select({ vendorId: aiNotes.vendorId, text: aiNotes.text })
        .from(aiNotes)
        .where(and(inArray(aiNotes.vendorId, vendorRows.map((v) => v.id)), eq(aiNotes.active, true), isNotNull(aiNotes.vendorId), isNull(aiNotes.weddingId)))
    : [];
  const vendorName = new Map(vendorRows.map((v) => [v.id, v.name]));
  const [requestRows, quoteRows] = chat.serviceId
    ? await Promise.all([
        db
          .select({ vendorName: vendors.name, status: leads.status })
          .from(leads)
          .innerJoin(vendors, eq(vendors.id, leads.vendorId))
          .where(and(eq(leads.weddingId, chat.weddingId), eq(leads.serviceId, chat.serviceId))),
        sharedQuotes(db, chat.weddingId, chat.serviceId),
      ])
    : [[], []];

  const svcName = new Map(svcRows.map((s) => [s.slug, s.name]));
  const system = buildSystem({
    today: todayIST(),
    chatTitle: service ? `${service.name} chat` : "Main Vivaha assistant chat (all services)",
    serviceNames: svcRows.map((s) => s.name),
    switchTargets: service ? undefined : svcRows.map((s) => ({ slug: s.slug, name: s.name })),
    weddingFacts: facts.filter((f) => f.scope === "wedding"),
    serviceFacts: facts
      .filter((f) => f.scope !== "wedding")
      .map((f) => ({ key: f.key, value: f.value, serviceName: service ? undefined : (svcName.get(f.scope) ?? f.scope) })),
    turn: {
      userStyle: writingStyle(recent.find((m) => m.role === "user")?.text ?? ""),
      firstReply: !chat.summaryText && !recent.some((m) => m.role === "assistant"),
      lastEndedWithQuestion: /[?？]\s*$/.test(recent.find((m) => m.role === "assistant")?.text.replace(/\[(v\d+|switch:[a-z_]+)\]/g, "").trim() ?? ""),
    },
    serviceStatuses: statusRows.map((s) => ({ name: s.name, label: SERVICE_STATUS_LABELS[s.status].label })),
    aiNotes: [...notes.map((n) => n.text), ...vendorNotes.map((n) => `About ${vendorName.get(n.vendorId!)}: ${n.text}`)],
    vendors: vendorRows.map((v, i) => ({
      ref: `v${i + 1}`,
      name: v.name,
      area: v.area,
      // The main chat lists every vendor: keep it short there.
      about: chat.serviceId ? v.about : null,
      service: chat.serviceId ? null : v.service,
      budgetRange: v.budgetRange,
    })),
    summary: chat.summaryText,
    requests: requestRows.map((r) => ({ vendorName: r.vendorName, statusText: LEAD_STATUS_FOR_USER[r.status] })),
    quotes: quoteRows.map((q) => ({ vendorName: q.vendorName, summary: q.summary })),
  });

  const history: AiMessage[] = recent
    .reverse()
    .map((m) => ({ role: m.role, text: m.text }));
  // Providers expect the conversation to start with the user.
  while (history.length && history[0]!.role === "assistant") history.shift();
  const last = history.at(-1);
  if (last?.role === "user") {
    const saved = facts.find((f) => f.scope === "wedding" && f.key === "reply_language")?.value;
    history[history.length - 1] = { ...last, text: last.text + languageNote(writingStyle(last.text), saved) };
  }
  /** [v1] in the reply = vendorRefs[0]. */
  const vendorRefs = vendorRows.map((v) => v.id);
  const switchSlugs = service ? [] : svcRows.map((s) => s.slug);
  return { system, history, vendorRefs, switchSlugs };
}
