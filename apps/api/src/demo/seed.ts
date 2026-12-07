import { and, eq } from "drizzle-orm";
import { monotonicFactory } from "ulidx";
import { runBatch, type Db } from "../db/client";
import { adminAlerts, chats, emergencyContacts, leads, meetings, messages, notifications, quotes, services, users, vendors, weddingServices, weddings } from "../db/schema";
import { factWriteQueries } from "../memory/store";
import { ensureWedding } from "../routes/wedding";

const DAY = 86_400_000;

function isoDay(ms: number) {
  return new Date(ms + 5.5 * 3600_000).toISOString().slice(0, 10);
}

/** Wipe the demo family's wedding (everything hangs off it) and their notifications. */
export async function clearDemoFamily(db: Db, userId: string) {
  await db.batch([
    db.delete(notifications).where(eq(notifications.userId, userId)),
    db.delete(weddings).where(eq(weddings.ownerUserId, userId)),
  ]);
}

/**
 * A believable wedding, 70 days away, with example chats that show the flows:
 * onboarding, Thanglish, a liked decoration sample, a quote request (with consent),
 * a shared quote, a meeting request and staff alerts.
 */
export async function seedDemoFamily(db: Db, userId: string) {
  const wedding = await ensureWedding(db, userId);
  const now = Date.now();
  const date = isoDay(now + 70 * DAY);
  const ulid = monotonicFactory();
  let t = now - 3 * DAY;
  const at = (gapMin: number) => (t += gapMin * 60_000);

  await db.update(weddings).set({ brideName: "Priya", groomName: "Karthik", weddingDate: date, guestCount: 400, budgetBand: "5l_to_10l" }).where(eq(weddings.id, wedding.id));

  const deco = (await db.query.services.findFirst({ where: eq(services.slug, "decoration") }))!;
  // Prefer the seeded demo vendor; fall back to any active decoration vendor; without one, skip the quote part.
  const vendor =
    (await db.query.vendors.findFirst({ where: eq(vendors.id, "demo_v_deco_1") })) ??
    (await db.query.vendors.findFirst({ where: and(eq(vendors.serviceId, deco.id), eq(vendors.active, true)) }));
  const vName = vendor?.name ?? "the decorator";
  const assistant = (await db.query.chats.findFirst({ where: and(eq(chats.weddingId, wedding.id), eq(chats.chatKey, "assistant")) }))!;
  await db.insert(chats).values({ weddingId: wedding.id, chatKey: "service:decoration", kind: "service", serviceId: deco.id }).onConflictDoNothing();
  const decoChat = (await db.query.chats.findFirst({ where: and(eq(chats.weddingId, wedding.id), eq(chats.chatKey, "service:decoration")) }))!;

  const rows: (typeof messages.$inferInsert)[] = [];
  const say = (chatId: string, pairs: [string, string][]) => {
    for (const [u, a] of pairs) {
      const uid = ulid(at(5));
      rows.push({ id: uid, chatId, weddingId: wedding.id, role: "user", text: u, aiStatus: "ok", extractStatus: "done", createdAt: new Date(t) });
      rows.push({ id: ulid(at(1)), chatId, weddingId: wedding.id, role: "assistant", text: a, replyToId: uid, aiStatus: "ok", extractStatus: "skipped", createdAt: new Date(t) });
    }
  };
  say(assistant.id, [
    [
      `Vanakkam! Engaloda wedding ${date} la, Thanjavur la. Around 400 guests varuvanga.`,
      `Vanakkam! Congratulations 🎉 ${date}, 400 guests nu note panniten. Mahal fix aagiducha?`,
    ],
    ["Mahal innum fix aagala. Total budget around 8 lakh.", "Sari, ₹5 to 10 lakh range nu vechukren. Mahal options paakalama, illa decoration first?"],
    ["Decoration first paakanum. Traditional marigold style romba pidikum.", "Super choice! Decoration chat la trusted vendors and sample photos irukku. Angey poi paakalam."],
  ]);
  say(decoChat.id, [
    [
      "Show me traditional stage ideas",
      `Two styles from Vivaha's trusted vendors:\n1) ${vName}: marigold and jasmine stage\n2) Thoranam Stage Works (Demo): banana-leaf and thoranam entrance\nWhich one do you like?`,
    ],
    [`I like Decoration 1, the marigold stage from ${vName}`, `Noted: you like ${vName}'s marigold stage. Shall Vivaha staff get a quote from them? Tap “Get a quote” on the Decoration page.`],
  ]);
  const consentId = ulid(at(3));
  rows.push({ id: consentId, chatId: decoChat.id, weddingId: wedding.id, role: "user", text: `Yes, share my details with ${vName} for a quote.`, aiStatus: "ok", extractStatus: "skipped", createdAt: new Date(t) });
  rows.push({ id: ulid(at(1)), chatId: decoChat.id, weddingId: wedding.id, role: "assistant", text: `Done. Vivaha staff will contact ${vName} and share the quote with you on WhatsApp.`, replyToId: consentId, aiStatus: "ok", extractStatus: "skipped", createdAt: new Date(t) });

  // One insert per message: D1 allows at most 100 bound values per statement.
  await runBatch(db, [
    ...rows.map((r) => db.insert(messages).values(r)),
    db.update(chats).set({ lastMessageAt: new Date(t - 4 * 60_000) }).where(eq(chats.id, assistant.id)),
    db.update(chats).set({ lastMessageAt: new Date(t) }).where(eq(chats.id, decoChat.id)),
    db.update(users).set({ phone: "+919876543210" }).where(eq(users.id, userId)),
    db.update(weddingServices).set({ status: "discussing" }).where(and(eq(weddingServices.weddingId, wedding.id), eq(weddingServices.serviceId, deco.id))),
    db.insert(emergencyContacts).values([
      { weddingId: wedding.id, name: "Raman (Bride's father)", relation: "Bride's father", phone: "+919800000001" },
      { weddingId: wedding.id, name: "Decorator contact", relation: "Vendor", phone: "+919800000002" },
    ]),
  ]);
  if (vendor) await seedDemoLead(db, { weddingId: wedding.id, serviceId: deco.id, vendorId: vendor.id, vName, consentId, t, now, userId });

  const facts = factWriteQueries(
    db,
    wedding.id,
    [
      { scope: "wedding", key: "wedding_date", value: date },
      { scope: "wedding", key: "guest_count", value: 400 },
      { scope: "wedding", key: "budget", value: { band: "5l_to_10l", amountInr: 800000 } },
      { scope: "wedding", key: "bride_name", value: "Priya" },
      { scope: "wedding", key: "groom_name", value: "Karthik" },
      { scope: "decoration", key: "style_preferences", value: ["traditional marigold"] },
      { scope: "decoration", key: "liked_samples", value: [`Decoration 1: ${vName} marigold stage`] },
    ],
    { type: "ai", id: null },
  );
  await db.batch(facts as [(typeof facts)[number], ...typeof facts]);
}

async function seedDemoLead(
  db: Db,
  a: { weddingId: string; serviceId: string; vendorId: string; vName: string; consentId: string; t: number; now: number; userId: string },
) {
  const { weddingId, userId, vName, t, now } = a;
  const [lead] = await db
    .insert(leads)
    .values({ weddingId, serviceId: a.serviceId, vendorId: a.vendorId, consentAt: new Date(t), consentMsgId: a.consentId, status: "shared_with_user", qualityScore: 72 })
    .returning();
  const leadId = lead!.id;
  await db.batch([
    db.insert(quotes).values({ leadId, summary: "Marigold + jasmine stage, entrance arch and hall decoration. Includes setup and removal. Valid for 30 days.", amountNote: "Demo: ₹1.2 lakh quoted", createdBy: "demo", sharedOnWhatsappAt: new Date(t + 3600_000) }),
    db.insert(meetings).values({ weddingId: weddingId, leadId, preferredDate: isoDay(now + 3 * DAY), slot: "evening" }),
    db.insert(notifications).values([
      { userId, type: "service_status", title: "Decoration: Discussing", body: "Vivaha staff is talking to vendors for you.", link: "/services/decoration" },
      { userId, type: "quote_shared", title: `Quote from ${vName}`, body: "Vivaha staff sent you the quote on WhatsApp.", link: "/services/decoration" },
    ]),
    db.insert(adminAlerts).values([
      { type: "new_lead", weddingId: weddingId, refId: leadId, detail: `Demo: Priya wants a decoration quote from ${vName}` },
      { type: "meeting_request", weddingId: weddingId, detail: "Demo: meeting request, evening, in 3 days" },
    ]),
  ]);
}
