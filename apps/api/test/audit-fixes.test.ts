/**
 * Regression tests for the 2026-12-07 backend audit (H1-H4, M1-M5, L2, L4, L6, L7).
 * Each test reproduces the bug the audit found and checks the fix.
 */
import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { monotonicFactory } from "ulidx";
import { getDb } from "../src/db/client";
import { deleteRequestedAccounts } from "../src/jobs/cron";
import { extractMessage } from "../src/memory/extract";
import { timeLeft, AiBusyError } from "../src/ai/provider";
import { takeToken } from "../src/lib/ratelimit";
import { api, loginAs } from "./helpers";
import { installFakeAi } from "./fake-ai";

const ai = installFakeAi();
beforeEach(() => ai.reset());
const db = getDb(env.DB);
const ulid = monotonicFactory();

beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_DEMO_SEED, "demo_seed_audit_test");
  // One sample (demo) vendor stays a sample; one is treated as real for the lead tests.
  await env.DB.prepare("UPDATE vendors SET active = 1 WHERE is_demo = 1").run();
  await env.DB.prepare("UPDATE vendors SET is_demo = 0 WHERE id = 'demo_v_photo_1'").run();
});

let k = 0;
const cid = () => `af_${++k}_${Math.random().toString(36).slice(2, 10)}`;

async function planner(phone = true) {
  const u = await loginAs();
  const w = await api("/api/wedding", { cookie: u.cookie, method: "POST" });
  if (phone) await api("/api/me", { cookie: u.cookie, method: "PATCH", body: { phone: "9840012345" } });
  return { ...u, weddingId: w.json.wedding.id as string };
}
const send = (cookie: string, text: string, clientMsgId = cid(), chatKey = "assistant") =>
  api(`/api/chats/${chatKey}/messages`, { cookie, method: "POST", body: { clientMsgId, text } });

async function userMessage(weddingId: string, text: string, chatKey = "service:photography") {
  const svc = chatKey.startsWith("service:") ? chatKey.slice(8) : null;
  await env.DB.prepare("INSERT OR IGNORE INTO chats (id, wedding_id, kind, service_id, chat_key) VALUES (?, ?, ?, ?, ?)")
    .bind(`c_${weddingId}_${chatKey}`, weddingId, svc ? "service" : "assistant", svc ? `svc_${svc}` : null, chatKey)
    .run();
  const chat = await env.DB.prepare("SELECT id FROM chats WHERE wedding_id = ? AND chat_key = ?").bind(weddingId, chatKey).first<{ id: string }>();
  const id = ulid();
  await env.DB.prepare("INSERT INTO messages (id, chat_id, wedding_id, role, text, ai_status, created_at) VALUES (?, ?, ?, 'user', ?, 'ok', ?)")
    .bind(id, chat!.id, weddingId, text, Date.now())
    .run();
  return id;
}

describe("H1 memory never jams when a list is full", () => {
  it("drops the oldest item instead of failing, and the message is done", async () => {
    const u = await planner();
    const full = Array.from({ length: 10 }, (_, i) => `Studio ${i + 1}`);
    await env.DB.prepare("INSERT INTO memory_facts (id, wedding_id, scope, key, value_json, set_by) VALUES (?, ?, 'photography', 'preferred_vendors', ?, 'ai')")
      .bind(ulid(), u.weddingId, JSON.stringify(full))
      .run();
    ai.setExtract(() => JSON.stringify({ facts: [{ scope: "photography", key: "preferred_vendors", op: "add", value: "Studio 11" }] }));
    const id = await userMessage(u.weddingId, "I also like Studio 11");
    expect(await extractMessage(env, db, id)).toBe("done");
    const row = await env.DB.prepare("SELECT value_json FROM memory_facts WHERE wedding_id = ? AND key = 'preferred_vendors'").bind(u.weddingId).first<{ value_json: string }>();
    const list = JSON.parse(row!.value_json) as string[];
    expect(list).toHaveLength(10);
    expect(list.at(-1)).toBe("Studio 11");
    expect(list).not.toContain("Studio 1");
  });
});

describe("H2 parallel sends cannot beat the per-minute limit", () => {
  it("accepts at most 8 of 20 simultaneous messages", async () => {
    const u = await planner();
    const results = await Promise.all(Array.from({ length: 20 }, (_, i) => send(u.cookie, `message number ${i} about the mahal`)));
    const ok = results.filter((r) => r.status === 200).length;
    expect(ok).toBeLessThanOrEqual(8);
    expect(results.filter((r) => r.status === 429).length).toBeGreaterThanOrEqual(12);
    expect(ai.calls.length).toBeLessThanOrEqual(8);
  });

  it("the counter is atomic", async () => {
    const key = `t:${cid()}`;
    const got = await Promise.all(Array.from({ length: 15 }, () => takeToken(db, key, 60_000, 5)));
    expect(got.filter(Boolean)).toHaveLength(5);
  });
});

describe("H3 retries after 'busy' are capped and counted", () => {
  it("allows 3 AI tries for one saved message, then refuses", async () => {
    const u = await planner();
    ai.setMode("busy");
    const id = cid();
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) statuses.push((await send(u.cookie, "hello there", id)).status);
    // First send + 3 retries reach the AI; the rest are refused without an AI call.
    expect(statuses.slice(0, 4)).toEqual([503, 503, 503, 503]);
    expect(statuses.slice(4)).toEqual([429, 429]);
    expect(ai.calls).toHaveLength(4);
  });
});

describe("H4 sample (demo) vendors are not live", () => {
  it("the AI is not offered them and a quote request for one is refused", async () => {
    let system = "";
    ai.setReply((req) => {
      system = req.system;
      return "ok";
    });
    const u = await planner();
    await send(u.cookie, "show me a DJ", cid(), "service:dj");
    expect(system).not.toContain("(Demo)");
    const r = await api("/api/leads", { cookie: u.cookie, method: "POST", body: { vendorId: "demo_v_dj_1", consent: true, clientMsgId: cid() } });
    expect(r.status).toBe(404);
  });
});

describe("L2 quotes only for vendors shown in this family's chat", () => {
  it("refuses a guessed vendor id, accepts one the AI showed", async () => {
    const u = await planner();
    const ask = () => api("/api/leads", { cookie: u.cookie, method: "POST", body: { vendorId: "demo_v_photo_1", consent: true, clientMsgId: cid() } });
    expect((await ask()).status).toBe(404);
    ai.setReply((req) => {
      const line = req.system.split("\n").find((l) => l.includes("Big Temple Frames"))!;
      return `Try [${/\[(v\d+)\]/.exec(line)![1]}]`;
    });
    await send(u.cookie, "photographer please", cid(), "service:photography");
    expect((await ask()).status).toBe(201);
  });
});

describe("M1 archived weddings", () => {
  it("cannot chat, ask for quotes or book meetings", async () => {
    const u = await planner();
    await env.DB.prepare("UPDATE weddings SET archived_at = ? WHERE id = ?").bind(Date.now(), u.weddingId).run();
    expect((await send(u.cookie, "hello")).json.error).toBe("archived");
    expect(ai.calls).toHaveLength(0);
    const tomorrow = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    expect((await api("/api/meetings", { cookie: u.cookie, method: "POST", body: { preferredDate: tomorrow, slot: "morning" } })).json.error).toBe("archived");
    expect((await api("/api/leads", { cookie: u.cookie, method: "POST", body: { vendorId: "demo_v_photo_1", consent: true, clientMsgId: cid() } })).json.error).toBe("archived");
  });
});

describe("M2 and M3 profile edits and memory", () => {
  it("clearing a field clears it from AI memory", async () => {
    const u = await planner();
    let w = (await api("/api/wedding", { cookie: u.cookie })).json.wedding;
    w = (await api("/api/wedding", { cookie: u.cookie, method: "PATCH", body: { version: w.version, venueText: "Sri Mahal" } })).json.wedding;
    let mem = await env.DB.prepare("SELECT count(*) AS n FROM memory_facts WHERE wedding_id = ? AND key = 'venue'").bind(u.weddingId).first<{ n: number }>();
    expect(mem!.n).toBe(1);
    await api("/api/wedding", { cookie: u.cookie, method: "PATCH", body: { version: w.version, venueText: "" } });
    mem = await env.DB.prepare("SELECT count(*) AS n FROM memory_facts WHERE wedding_id = ? AND key = 'venue'").bind(u.weddingId).first<{ n: number }>();
    expect(mem!.n).toBe(0);
  });

  it("saving a budget band keeps the amount said in chat", async () => {
    const u = await planner();
    await env.DB.prepare("INSERT INTO memory_facts (id, wedding_id, scope, key, value_json, set_by) VALUES (?, ?, 'wedding', 'budget', ?, 'ai')")
      .bind(ulid(), u.weddingId, JSON.stringify({ band: "5l_to_10l", amountInr: 800000, note: "excluding gold" }))
      .run();
    const w = (await api("/api/wedding", { cookie: u.cookie })).json.wedding;
    await api("/api/wedding", { cookie: u.cookie, method: "PATCH", body: { version: w.version, budgetBand: "10l_to_20l" } });
    const row = await env.DB.prepare("SELECT value_json FROM memory_facts WHERE wedding_id = ? AND key = 'budget'").bind(u.weddingId).first<{ value_json: string }>();
    expect(JSON.parse(row!.value_json)).toEqual({ band: "10l_to_20l", amountInr: 800000, note: "excluding gold" });
  });
});

describe("M4 write limit outside chat", () => {
  it("stops a script that loops a write route", async () => {
    const u = await planner(false);
    let last = 0;
    for (let i = 0; i < 65; i++) last = (await api("/api/notifications/read", { cookie: u.cookie, method: "POST", body: {} })).status;
    expect(last).toBe(429);
  });
});

describe("M5 delete-my-data scrubs the audit log", () => {
  it("keeps ids but drops personal text", async () => {
    const u = await planner();
    await env.DB.prepare("INSERT INTO audit_log (id, actor_id, action, entity, entity_id, before_json, after_json) VALUES (?, 'admin1', 'note', 'wedding', ?, ?, ?)")
      .bind(ulid(), u.weddingId, '{"venue":"Sri Mahal"}', '{"venue":"Other Mahal"}')
      .run();
    await env.DB.prepare("UPDATE users SET delete_requested_at = ? WHERE id = ?").bind(Date.now() - 30 * 86_400_000, u.id).run();
    await deleteRequestedAccounts(db);
    const row = await env.DB.prepare("SELECT before_json, after_json FROM audit_log WHERE entity_id = ? AND action = 'note'").bind(u.weddingId).first();
    expect(row).toEqual({ before_json: null, after_json: null });
  });
});

describe("L4 and L7 admin", () => {
  it("marking a quote shared twice notifies once; reading a chat is logged", async () => {
    const admin = await loginAs({ role: "admin" });
    const u = await planner();
    const leadId = ulid();
    await env.DB.prepare("INSERT INTO leads (id, wedding_id, service_id, vendor_id, consent_at) VALUES (?, ?, 'svc_photography', 'demo_v_photo_1', ?)").bind(leadId, u.weddingId, Date.now()).run();
    const qid = ulid();
    await env.DB.prepare("INSERT INTO quotes (id, lead_id, summary, created_by) VALUES (?, ?, 'Full day 80k', ?)").bind(qid, leadId, admin.id).run();
    await api(`/api/admin/quotes/${qid}/shared`, { cookie: admin.cookie, method: "POST" });
    await api(`/api/admin/quotes/${qid}/shared`, { cookie: admin.cookie, method: "POST" });
    const n = await env.DB.prepare("SELECT count(*) AS n FROM notifications WHERE user_id = ? AND type = 'quote_shared'").bind(u.id).first<{ n: number }>();
    expect(n!.n).toBe(1);

    const chat = await env.DB.prepare("SELECT id FROM chats WHERE wedding_id = ? AND chat_key = 'assistant'").bind(u.weddingId).first<{ id: string }>();
    await api(`/api/admin/chats/${chat!.id}/messages`, { cookie: admin.cookie });
    const log = await env.DB.prepare("SELECT actor_id FROM audit_log WHERE action = 'chat_read' AND entity_id = ?").bind(chat!.id).first<{ actor_id: string }>();
    expect(log!.actor_id).toBe(admin.id);
  });
});

describe("L6 one time budget across AI fallbacks", () => {
  it("refuses to start a provider call once the deadline is near", () => {
    expect(timeLeft({}, 15_000)).toBe(15_000);
    expect(timeLeft({ deadline: Date.now() + 5_000 }, 15_000)).toBeLessThanOrEqual(5_000);
    expect(() => timeLeft({ deadline: Date.now() + 500 }, 15_000)).toThrow(AiBusyError);
  });
});
