import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { api, loginAs } from "./helpers";
import { installFakeAi } from "./fake-ai";

const ai = installFakeAi();
beforeEach(() => ai.reset());

async function planner() {
  const u = await loginAs();
  const w = await api("/api/wedding", { cookie: u.cookie, method: "POST" });
  return { ...u, weddingId: w.json.wedding.id as string };
}
const addFact = (weddingId: string, id: string, scope: string, key: string, valueJson: string) =>
  env.DB.prepare("INSERT INTO memory_facts (id, wedding_id, scope, key, value_json, set_by) VALUES (?, ?, ?, ?, ?, 'ai')").bind(id, weddingId, scope, key, valueJson).run();

describe("admin routes are admin-only", () => {
  it("refuses every admin route to a normal user", async () => {
    const u = await planner();
    for (const [method, path] of [
      ["GET", "/api/admin/inbox"],
      ["GET", "/api/admin/customers"],
      ["GET", `/api/admin/customers/${u.id}`],
      ["POST", `/api/admin/users/${u.id}/unblock`],
      ["PATCH", `/api/admin/users/${u.id}/role`],
      ["GET", "/api/admin/audit"],
    ] as const) {
      const r = await api(path, { cookie: u.cookie, method, body: method === "GET" ? undefined : { role: "admin" } });
      expect(r.status, `${method} ${path}`).toBe(403);
    }
    const row = await env.DB.prepare("SELECT role FROM users WHERE id = ?").bind(u.id).first();
    expect(row).toEqual({ role: "user" });
  });
});

describe("customers and chats", () => {
  it("lists and searches customers, and shows one in full", async () => {
    const admin = await loginAs({ role: "admin" });
    const u = await planner();
    await env.DB.prepare("UPDATE users SET name = 'Meenakshi Sundaram' WHERE id = ?").bind(u.id).run();
    const list = await api("/api/admin/customers?q=Meenakshi", { cookie: admin.cookie });
    expect(list.json.customers.map((x: { userId: string }) => x.userId)).toEqual([u.id]);

    await api("/api/chats/assistant/messages", { cookie: u.cookie, method: "POST", body: { clientMsgId: "adm_chat_1", text: "We need a hall" } });
    const detail = await api(`/api/admin/customers/${u.id}`, { cookie: admin.cookie });
    expect(detail.json.wedding.id).toBe(u.weddingId);
    expect(detail.json.services).toHaveLength(11);
    const chat = detail.json.chats.find((x: { chatKey: string }) => x.chatKey === "assistant");
    expect(chat.messageCount).toBe(2);
    const msgs = await api(`/api/admin/chats/${chat.id}/messages`, { cookie: admin.cookie });
    expect(msgs.json.messages.map((m: { text: string }) => m.text)).toEqual(["We need a hall", "Reply to: We need a hall"]);
  });
});

describe("memory review", () => {
  it("lets the admin correct a fact, records why, and the AI uses the correction", async () => {
    const admin = await loginAs({ role: "admin" });
    const u = await planner();
    await addFact(u.weddingId, `fx_${u.id}`, "wedding", "guest_count", "5000");
    const r = await api(`/api/admin/facts/fx_${u.id}`, { cookie: admin.cookie, method: "PATCH", body: { value: 500, reason: "typo in chat" } });
    expect(r.status).toBe(200);
    const fact = await env.DB.prepare("SELECT value_json, set_by, version FROM memory_facts WHERE id = ?").bind(`fx_${u.id}`).first();
    expect(fact).toEqual({ value_json: "500", set_by: "admin", version: 2 });
    const hist = await api(`/api/admin/facts/fx_${u.id}/history`, { cookie: admin.cookie });
    expect(hist.json.changes[0]).toMatchObject({ oldValueJson: "5000", newValueJson: "500", reason: "typo in chat", actorType: "admin" });
    const audit = await api(`/api/admin/audit?entity=memory_fact&entityId=fx_${u.id}`, { cookie: admin.cookie });
    expect(audit.json.entries[0]).toMatchObject({ action: "fact_edit", actorId: admin.id });

    await api("/api/chats/assistant/messages", { cookie: u.cookie, method: "POST", body: { clientMsgId: "adm_fix_1", text: "how many guests did I say?" } });
    expect(ai.calls.at(-1)!.system).toContain("Guest count: 500");
  });

  it("rejects a corrected value that breaks the whitelist rules", async () => {
    const admin = await loginAs({ role: "admin" });
    const u = await planner();
    await addFact(u.weddingId, `fy_${u.id}`, "wedding", "guest_count", "300");
    const r = await api(`/api/admin/facts/fy_${u.id}`, { cookie: admin.cookie, method: "PATCH", body: { value: "lots" } });
    expect(r.status).toBe(400);
  });

  it("can block a fact so the AI stops seeing it", async () => {
    const admin = await loginAs({ role: "admin" });
    const u = await planner();
    await addFact(u.weddingId, `fz_${u.id}`, "wedding", "venue", '"Wrong Hall"');
    await api(`/api/admin/facts/fz_${u.id}`, { cookie: admin.cookie, method: "PATCH", body: { status: "blocked" } });
    await api("/api/chats/assistant/messages", { cookie: u.cookie, method: "POST", body: { clientMsgId: "adm_blk_1", text: "hi" } });
    expect(ai.calls.at(-1)!.system).not.toContain("Wrong Hall");
    const mine = await api("/api/memory", { cookie: u.cookie });
    expect(JSON.stringify(mine.json)).not.toContain("Wrong Hall");
  });

  it("adds a fact by hand and an AI note that reaches the AI", async () => {
    const admin = await loginAs({ role: "admin" });
    const u = await planner();
    expect((await api(`/api/admin/weddings/${u.weddingId}/facts`, { cookie: admin.cookie, method: "POST", body: { scope: "photography", key: "photography_style", value: "Candid only" } })).status).toBe(201);
    expect((await api(`/api/admin/weddings/${u.weddingId}/ai-notes`, { cookie: admin.cookie, method: "POST", body: { text: "Father prefers Tamil replies" } })).status).toBe(201);
    expect((await api(`/api/admin/weddings/${u.weddingId}/notes`, { cookie: admin.cookie, method: "POST", body: { text: "Called on Monday, very serious" } })).status).toBe(201);
    await api("/api/chats/service:photography/messages", { cookie: u.cookie, method: "POST", body: { clientMsgId: "adm_note_1", text: "suggest a style" } });
    const sys = ai.calls.at(-1)!.system;
    expect(sys).toContain("Photography style: Candid only");
    expect(sys).toContain("Father prefers Tamil replies");
    expect(sys).not.toContain("very serious"); // internal notes never reach the AI
  });
});

describe("'This is wrong' from the user", () => {
  it("shows what Vivaha remembers, and a flag hides it from the AI and alerts the admin", async () => {
    const u = await planner();
    await addFact(u.weddingId, `fw_${u.id}`, "decoration", "liked_samples", '["Decoration 4"]');
    const mine = await api("/api/memory", { cookie: u.cookie });
    expect(mine.json.groups[0]).toMatchObject({ scope: "decoration", title: "Decoration", items: [{ label: "Samples you liked", value: ["Decoration 4"], flagged: false }] });

    const r = await api(`/api/memory/fw_${u.id}/flag`, { cookie: u.cookie, method: "POST", body: { note: "I liked 3, not 4" } });
    expect(r.json.ok).toBe(true);
    await api("/api/chats/service:decoration/messages", { cookie: u.cookie, method: "POST", body: { clientMsgId: "flag_msg_1", text: "hi" } });
    expect(ai.calls.at(-1)!.system).not.toContain("Decoration 4");
    const alert = await env.DB.prepare("SELECT detail FROM admin_alerts WHERE type = 'wrong_fact_flag' AND ref_id = ?").bind(`fw_${u.id}`).first();
    expect(alert).toEqual({ detail: 'User says "liked_samples" is wrong: I liked 3, not 4' });
  });

  it("cannot flag another family's fact", async () => {
    const a = await planner();
    const b = await planner();
    await addFact(a.weddingId, `fv_${a.id}`, "wedding", "venue", '"Hall"');
    expect((await api(`/api/memory/fv_${a.id}/flag`, { cookie: b.cookie, method: "POST", body: {} })).status).toBe(404);
  });
});

describe("blocking and roles", () => {
  it("blocks and unblocks a user, with reasons in the audit log", async () => {
    const admin = await loginAs({ role: "admin" });
    const u = await planner();
    expect((await api(`/api/admin/users/${u.id}/block`, { cookie: admin.cookie, method: "POST", body: {} })).status).toBe(400);
    await api(`/api/admin/users/${u.id}/block`, { cookie: admin.cookie, method: "POST", body: { reason: "abusive messages" } });
    expect((await api("/api/chats/assistant/messages", { cookie: u.cookie, method: "POST", body: { clientMsgId: "block_msg_1", text: "hi" } })).status).toBe(403);
    await api(`/api/admin/users/${u.id}/unblock`, { cookie: admin.cookie, method: "POST" });
    expect((await api("/api/chats/assistant/messages", { cookie: u.cookie, method: "POST", body: { clientMsgId: "block_msg_2", text: "hi" } })).status).toBe(200);
    const actions = await api(`/api/admin/audit?entity=user&entityId=${u.id}`, { cookie: admin.cookie });
    expect(actions.json.entries.map((e: { action: string }) => e.action)).toEqual(["user_unblock", "user_block"]);
  });

  it("never removes the last admin, and audits role changes", async () => {
    await env.DB.prepare("UPDATE users SET role = 'user' WHERE role = 'admin'").run();
    const only = await loginAs({ role: "admin" });
    const r = await api(`/api/admin/users/${only.id}/role`, { cookie: only.cookie, method: "PATCH", body: { role: "user" } });
    expect(r.json.error).toBe("last_admin");
    const u = await planner();
    expect((await api(`/api/admin/users/${u.id}/role`, { cookie: only.cookie, method: "PATCH", body: { role: "admin" } })).json.changed).toBe(true);
    const audit = await env.DB.prepare("SELECT action, after_json FROM audit_log WHERE entity_id = ? AND action = 'role_change'").bind(u.id).first();
    expect(audit).toEqual({ action: "role_change", after_json: '{"role":"admin"}' });
    // Now a second admin exists, so demoting the first is allowed.
    expect((await api(`/api/admin/users/${only.id}/role`, { cookie: u.cookie, method: "PATCH", body: { role: "user" } })).json.changed).toBe(true);
  });
});

describe("inbox", () => {
  it("counts open alerts by type and marks them done", async () => {
    const admin = await loginAs({ role: "admin" });
    await env.DB.prepare("INSERT INTO admin_alerts (id, type, detail) VALUES ('al_1', 'new_lead', 'x'), ('al_2', 'new_lead', 'y')").run();
    const before = await api("/api/admin/inbox", { cookie: admin.cookie });
    expect(before.json.openByType.new_lead).toBeGreaterThanOrEqual(2);
    expect((await api("/api/admin/inbox/al_1/done", { cookie: admin.cookie, method: "POST" })).json.done).toBe(true);
    expect((await api("/api/admin/inbox/al_1/done", { cookie: admin.cookie, method: "POST" })).json.done).toBe(false);
  });
});
