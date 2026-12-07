import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { api, loginAs } from "./helpers";
import { installFakeAi } from "./fake-ai";

const ai = installFakeAi();
beforeEach(() => ai.reset());
beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_DEMO_SEED, "demo_seed_vendors_test");
  // These tests use demo vendors as fixtures; the seed switches them off where real vendors exist.
  // Treat them as real here; tests that need a sample vendor flip one back.
  await env.DB.prepare("UPDATE vendors SET active = 1, is_demo = 0 WHERE is_demo = 1").run();
});

let k = 0;
const cid = () => `vd_${++k}_${Math.random().toString(36).slice(2, 10)}`;
const future = (days: number) => new Date(Date.now() + days * 86_400_000 + 5.5 * 3_600_000).toISOString().slice(0, 10);

async function planner(withPhone = true) {
  const u = await loginAs();
  const w = await api("/api/wedding", { cookie: u.cookie, method: "POST" });
  if (withPhone) await api("/api/me", { cookie: u.cookie, method: "PATCH", body: { phone: "9840012345" } });
  const weddingId = w.json.wedding.id as string;
  await showAllVendors(weddingId);
  return { ...u, weddingId };
}
/** A quote can only be asked for a vendor Vivaha showed in chat: record a reply that showed every vendor. */
async function showAllVendors(weddingId: string) {
  const ids = (await env.DB.prepare("SELECT id FROM vendors").all<{ id: string }>()).results.map((r) => r.id);
  const chat = await env.DB.prepare("SELECT id FROM chats WHERE wedding_id = ? AND chat_key = 'assistant'").bind(weddingId).first<{ id: string }>();
  await env.DB.prepare(
    "INSERT INTO messages (id, chat_id, wedding_id, role, text, vendor_ids_json, ai_status, extract_status, created_at) VALUES (?, ?, ?, 'assistant', 'Options', ?, 'ok', 'skipped', ?)",
  )
    .bind(`00SHOWN${Math.random().toString(36).slice(2, 12).toUpperCase()}`, chat!.id, weddingId, JSON.stringify(ids), Date.now() - 120_000)
    .run();
}
const askQuote = (cookie: string, vendorId: string, consent: unknown = true) =>
  api("/api/leads", { cookie, method: "POST", body: { vendorId, consent, clientMsgId: cid() } });

describe("vendors in chat", () => {
  it("are not listed on the service screen", async () => {
    const u = await planner();
    const r = await api("/api/services/photography", { cookie: u.cookie });
    expect(r.status).toBe(200);
    expect(r.json.service).toMatchObject({ slug: "photography", status: "not_started", label: "Not started" });
    expect(r.json.guide.title).toBe("Wedding photography");
    expect(r.json.vendors).toBeUndefined();
  });

  it("show as cards with name, budget and photos when the AI tags them, never phone or prices", async () => {
    const admin = await loginAs({ role: "admin" });
    await api("/api/admin/vendors/demo_v_photo_1", {
      cookie: admin.cookie,
      method: "PATCH",
      body: { phone: "9876543210", priceNotes: "Rs 1.2L full day", budgetRange: "₹50,000 to ₹1 lakh", adminNotes: "secret note" },
    });
    let tag = "";
    ai.setReply((req) => {
      const line = req.system.split("\n").find((l) => l.includes("Big Temple Frames (Demo)"))!;
      expect(line).toContain("Usual budget: ₹50,000 to ₹1 lakh");
      expect(line).not.toContain("9876543210");
      tag = /\[(v\d+)\]/.exec(line)![1]!;
      return `Here are two good options:\n[${tag}]\n[v99]`;
    });
    const u = await planner();
    const r = await api("/api/chats/service:photography/messages", { cookie: u.cookie, method: "POST", body: { clientMsgId: cid(), text: "show me photographers" } });
    expect(r.status).toBe(200);
    expect(r.json.reply.text).toBe("Here are two good options:");
    // [v99] is not on the list: ignored, so the AI can never show an unknown vendor.
    expect(r.json.reply.vendors).toHaveLength(1);
    expect(r.json.reply.vendors[0]).toMatchObject({ id: "demo_v_photo_1", name: "Big Temple Frames (Demo)", budgetRange: "₹50,000 to ₹1 lakh", serviceSlug: "photography" });
    expect(Object.keys(r.json.reply.vendors[0]).sort()).toEqual(["about", "area", "budgetRange", "id", "images", "isDemo", "name", "serviceName", "serviceSlug"]);
    const again = await api("/api/chats/service:photography/messages", { cookie: u.cookie });
    const text = JSON.stringify(again.json);
    expect(again.json.messages.at(-1).vendors[0].id).toBe("demo_v_photo_1");
    for (const secret of ["9876543210", "1.2L", "secret note", "not_contacted", "[v"]) expect(text).not.toContain(secret);
  });

  it("are offered in the main chat too, from every service", async () => {
    ai.setReply((req) => {
      const line = req.system.split("\n").find((l) => l.includes("Vazhai Ilai Caterers (Demo)"))!;
      expect(line).toContain("- Catering");
      return `Try this caterer [${/\[(v\d+)\]/.exec(line)![1]}]`;
    });
    const u = await planner();
    const r = await api("/api/chats/assistant/messages", { cookie: u.cookie, method: "POST", body: { clientMsgId: cid(), text: "suggest a caterer" } });
    expect(r.json.reply.text).toBe("Try this caterer");
    expect(r.json.reply.vendors[0]).toMatchObject({ name: "Vazhai Ilai Caterers (Demo)", serviceSlug: "catering" });
  });
});

describe("consent and leads", () => {
  it("never creates a lead without an explicit yes", async () => {
    const u = await planner();
    expect((await askQuote(u.cookie, "demo_v_deco_1", false)).status).toBe(400);
    expect((await askQuote(u.cookie, "demo_v_deco_1", "yes")).status).toBe(400);
    expect((await api("/api/leads", { cookie: u.cookie, method: "POST", body: { vendorId: "demo_v_deco_1", clientMsgId: cid() } })).status).toBe(400);
    const n = await env.DB.prepare("SELECT count(*) AS n FROM leads WHERE wedding_id = ?").bind(u.weddingId).first<{ n: number }>();
    expect(n?.n).toBe(0);
  });

  it("asks for a phone number first", async () => {
    const u = await planner(false);
    const r = await askQuote(u.cookie, "demo_v_deco_1");
    expect(r.status).toBe(409);
    expect(r.json.error).toBe("phone_needed");
  });

  it("creates the lead with proof of consent, tells staff, and the AI knows", async () => {
    const u = await planner();
    const r = await askQuote(u.cookie, "demo_v_deco_1");
    expect(r.status).toBe(201);
    expect(r.json.message).toMatch(/Vivaha staff will contact Kaveri Decor \(Demo\)/);
    const lead = await env.DB.prepare("SELECT l.status, l.quality_score, m.text FROM leads l JOIN messages m ON m.id = l.consent_msg_id WHERE l.id = ?").bind(r.json.leadId).first<{ status: string; quality_score: number; text: string }>();
    expect(lead).toMatchObject({ status: "new", text: "Yes, share my name, phone number, wedding date and guest count with Kaveri Decor (Demo)." });
    expect(lead!.quality_score).toBeGreaterThanOrEqual(0);
    const alert = await env.DB.prepare("SELECT detail FROM admin_alerts WHERE type = 'new_lead' AND ref_id = ?").bind(r.json.leadId).first<{ detail: string }>();
    expect(alert!.detail).toMatch(/^Decoration: Kaveri Decor \(Demo\)/);

    // Asking again does not make a second lead.
    expect((await askQuote(u.cookie, "demo_v_deco_1")).json.created).toBe(false);

    await api("/api/chats/service:decoration/messages", { cookie: u.cookie, method: "POST", body: { clientMsgId: cid(), text: "any update?" } });
    expect(ai.calls.at(-1)!.system).toContain("Kaveri Decor (Demo): Vivaha staff will contact the vendor soon");
  });

  it("refuses an inactive vendor", async () => {
    const admin = await loginAs({ role: "admin" });
    await api("/api/admin/vendors/demo_v_dj_2", { cookie: admin.cookie, method: "PATCH", body: { active: false } });
    const u = await planner();
    expect((await askQuote(u.cookie, "demo_v_dj_2")).status).toBe(404);
    expect(JSON.stringify((await api("/api/services/dj", { cookie: u.cookie })).json)).not.toContain("Thalam");
  });
});

describe("quotes", () => {
  it("go from staff to the user and into the AI's comparison", async () => {
    const admin = await loginAs({ role: "admin" });
    const u = await planner();
    const lead1 = (await askQuote(u.cookie, "demo_v_photo_1")).json.leadId;
    const lead2 = (await askQuote(u.cookie, "demo_v_photo_2")).json.leadId;

    await api(`/api/admin/leads/${lead1}`, { cookie: admin.cookie, method: "PATCH", body: { status: "quote_requested" } });
    const due = await env.DB.prepare("SELECT quote_due_at FROM leads WHERE id = ?").bind(lead1).first<{ quote_due_at: number }>();
    expect(due!.quote_due_at - Date.now()).toBeGreaterThan(23 * 3_600_000);

    const q1 = await api(`/api/admin/leads/${lead1}/quotes`, { cookie: admin.cookie, method: "POST", body: { summary: "Candid + traditional, 2 days, album included", amountNote: "Rs 95,000" } });
    const q2 = await api(`/api/admin/leads/${lead2}/quotes`, { cookie: admin.cookie, method: "POST", body: { summary: "Traditional only, 1 day, no album" } });
    // Not shared yet: the user and the AI cannot see it.
    expect((await api("/api/services/photography", { cookie: u.cookie })).json.quotes).toEqual([]);

    await api(`/api/admin/quotes/${q1.json.quote.id}/shared`, { cookie: admin.cookie, method: "POST" });
    await api(`/api/admin/quotes/${q2.json.quote.id}/shared`, { cookie: admin.cookie, method: "POST" });
    const screen = await api("/api/services/photography", { cookie: u.cookie });
    expect(screen.json.quotes).toHaveLength(2);
    expect(screen.json.requests.every((r: { statusText: string }) => r.statusText === "Quote shared on WhatsApp")).toBe(true);
    expect(JSON.stringify(screen.json)).not.toContain("95,000");

    await api("/api/chats/service:photography/messages", { cookie: u.cookie, method: "POST", body: { clientMsgId: cid(), text: "compare the two quotes" } });
    const sys = ai.calls.at(-1)!.system;
    expect(sys).toContain("Big Temple Frames (Demo): Candid + traditional, 2 days, album included");
    expect(sys).toContain("Silk Light Studio (Demo): Traditional only, 1 day, no album");
    expect(sys).not.toContain("95,000");
  });

  it("lists leads for staff with consent text, phone numbers and overdue timers", async () => {
    const admin = await loginAs({ role: "admin" });
    const u = await planner();
    const leadId = (await askQuote(u.cookie, "demo_v_cater_1")).json.leadId;
    await api(`/api/admin/leads/${leadId}`, { cookie: admin.cookie, method: "PATCH", body: { status: "quote_requested", quoteDueAt: new Date(Date.now() - 60_000).toISOString() } });
    const list = await api("/api/admin/leads", { cookie: admin.cookie });
    const row = list.json.leads.find((l: { id: string }) => l.id === leadId);
    expect(row).toMatchObject({ customerPhone: "+919840012345", quoteOverdue: true, vendorName: "Vazhai Ilai Caterers (Demo)" });
    expect(row.consentText).toMatch(/^Yes, share my name/);
  });
});

describe("meetings", () => {
  it("lets the user pick a date and slot, then staff confirms and the user is told", async () => {
    const admin = await loginAs({ role: "admin" });
    const u = await planner();
    expect((await api("/api/meetings", { cookie: u.cookie, method: "POST", body: { preferredDate: future(0), slot: "morning" } })).json.error).toBe("bad_date");
    expect((await api("/api/meetings", { cookie: u.cookie, method: "POST", body: { preferredDate: future(3), slot: "night" } })).status).toBe(400);
    const r = await api("/api/meetings", { cookie: u.cookie, method: "POST", body: { preferredDate: future(3), slot: "evening", serviceSlug: "mahal" } });
    expect(r.status).toBe(201);
    expect(r.json.message).toBe("Vivaha staff will call you to confirm the meeting.");
    const mine = await api("/api/meetings", { cookie: u.cookie });
    expect(mine.json.meetings[0]).toMatchObject({ slotText: "Evening (4 PM to 7 PM)", statusText: "Vivaha staff will call you to confirm the meeting" });

    await api(`/api/admin/meetings/${r.json.meetingId}`, { cookie: admin.cookie, method: "PATCH", body: { status: "confirmed", staffNote: "Called, 5 PM at the hall" } });
    expect((await api("/api/meetings", { cookie: u.cookie })).json.meetings[0].statusText).toBe("Meeting confirmed");
    const d = await api("/api/dashboard", { cookie: u.cookie });
    expect(d.json.unreadNotifications).toBe(1);
  });

  it("limits open meeting requests", async () => {
    const u = await planner();
    for (let i = 1; i <= 3; i++) await api("/api/meetings", { cookie: u.cookie, method: "POST", body: { preferredDate: future(i + 1), slot: "morning" } });
    expect((await api("/api/meetings", { cookie: u.cookie, method: "POST", body: { preferredDate: future(9), slot: "morning" } })).json.error).toBe("too_many");
  });
});

describe("admin vendor management", () => {
  it("deletes an unused demo vendor but only switches off one with leads", async () => {
    const admin = await loginAs({ role: "admin" });
    const made = await api("/api/admin/vendors", { cookie: admin.cookie, method: "POST", body: { serviceId: "svc_makeup", name: "Temp Studio", isDemo: true } });
    expect((await api(`/api/admin/vendors/${made.json.vendor.id}`, { cookie: admin.cookie, method: "DELETE" })).json.deleted).toBe(true);
    const u = await planner();
    await askQuote(u.cookie, "demo_v_makeup_1");
    const r = await api("/api/admin/vendors/demo_v_makeup_1", { cookie: admin.cookie, method: "DELETE" });
    expect(r.json).toMatchObject({ deleted: false, deactivated: true });
  });

  it("adds a new service to every existing wedding as Not started", async () => {
    const admin = await loginAs({ role: "admin" });
    const u = await planner();
    const r = await api("/api/admin/services", { cookie: admin.cookie, method: "POST", body: { slug: "mehendi", name: "Mehendi" } });
    expect(r.status).toBe(201);
    const d = await api("/api/dashboard", { cookie: u.cookie });
    expect(d.json.services.at(-1)).toMatchObject({ slug: "mehendi", status: "not_started" });
    expect((await api("/api/admin/services", { cookie: admin.cookie, method: "POST", body: { slug: "Bad Slug", name: "x" } })).status).toBe(400);
  });

  it("passes vendor advice from staff to the AI", async () => {
    const admin = await loginAs({ role: "admin" });
    await api("/api/admin/vendors/demo_v_trans_1/ai-notes", { cookie: admin.cookie, method: "POST", body: { text: "Weekdays only in December" } });
    const u = await planner();
    await api("/api/chats/service:transport/messages", { cookie: u.cookie, method: "POST", body: { clientMsgId: cid(), text: "cars?" } });
    expect(ai.calls.at(-1)!.system).toContain("About Cauvery Travels (Demo): Weekdays only in December");
  });
});

describe("route protection", () => {
  it("keeps guest pages open and unknown paths 404", async () => {
    expect((await api("/api/dashboard")).status).toBe(200);
    expect((await api("/api/health")).status).toBe(200);
    expect((await api("/api/nothing-here")).status).toBe(404);
    expect((await api("/api/services/photography")).status).toBe(401);
  });
});
