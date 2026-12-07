import { applyD1Migrations } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { afterEach, describe, expect, it } from "vitest";
import { getDb } from "../src/db/client";
import { checkJobHealth, deleteRequestedAccounts } from "../src/jobs/cron";
import { sendPendingPushes, setPushSenderForTests } from "../src/notify/push";
import { safeEqual } from "../src/routes/internal";
import { api, BASE, loginAs } from "./helpers";
import { installFakeAi } from "./fake-ai";

installFakeAi();
const db = getDb(env.DB);
afterEach(() => setPushSenderForTests(null));

async function planner() {
  const u = await loginAs();
  const w = await api("/api/wedding", { cookie: u.cookie, method: "POST" });
  return { ...u, weddingId: w.json.wedding.id as string };
}

describe("delete my data", () => {
  it("needs typed confirmation, stops chat, logs out every device and tells staff", async () => {
    const u = await planner();
    expect((await api("/api/me/delete", { cookie: u.cookie, method: "POST", body: { confirm: "yes" } })).json.error).toBe("confirm_needed");
    const r = await api("/api/me/delete", { cookie: u.cookie, method: "POST", body: { confirm: "DELETE" } });
    expect(r.json.message).toMatch(/deleted within 7 days/);
    expect((await api("/api/me", { cookie: u.cookie })).status).toBe(401); // session gone
    const alert = await env.DB.prepare("SELECT type FROM admin_alerts WHERE ref_id = ? AND type = 'delete_request'").bind(u.id).first();
    expect(alert).toEqual({ type: "delete_request" });
  });

  it("removes everything after the grace period", async () => {
    const u = await planner();
    await env.DB.prepare("INSERT INTO memory_facts (id, wedding_id, scope, key, value_json, set_by) VALUES (?, ?, 'wedding', 'venue', '\"Hall\"', 'ai')").bind(`pf_${u.id}`, u.weddingId).run();
    await env.DB.prepare("UPDATE users SET delete_requested_at = ? WHERE id = ?").bind(Date.now() - 8 * 86_400_000, u.id).run();
    const r = await deleteRequestedAccounts(db);
    expect(r.deleted).toBeGreaterThanOrEqual(1);
    for (const [table, col, id] of [["users", "id", u.id], ["weddings", "id", u.weddingId], ["memory_facts", "wedding_id", u.weddingId], ["wedding_services", "wedding_id", u.weddingId]]) {
      const n = await env.DB.prepare(`SELECT count(*) AS n FROM ${table} WHERE ${col} = ?`).bind(id).first<{ n: number }>();
      expect(n?.n, table).toBe(0);
    }
    const audit = await env.DB.prepare("SELECT actor_id, before_json FROM audit_log WHERE entity_id = ? AND action = 'user_delete'").bind(u.id).first();
    expect(audit).toEqual({ actor_id: "system", before_json: null });
  });

  it("lets an admin delete at once, only with the user's email typed", async () => {
    const admin = await loginAs({ role: "admin" });
    const u = await planner();
    const email = `${u.id}@example.com`;
    expect((await api(`/api/admin/users/${u.id}/delete`, { cookie: admin.cookie, method: "POST", body: { confirmEmail: "wrong@x.com" } })).json.error).toBe("confirm_needed");
    expect((await api(`/api/admin/users/${u.id}/delete`, { cookie: admin.cookie, method: "POST", body: { confirmEmail: email.toUpperCase() } })).json.ok).toBe(true);
    expect(await env.DB.prepare("SELECT id FROM weddings WHERE id = ?").bind(u.weddingId).first()).toBeNull();
  });
});

describe("archive", () => {
  it("turns off the family link when a wedding is archived", async () => {
    const admin = await loginAs({ role: "admin" });
    const u = await planner();
    const on = await api("/api/share", { cookie: u.cookie, method: "POST", body: { enabled: true } });
    await api(`/api/admin/weddings/${u.weddingId}/archive`, { cookie: admin.cookie, method: "POST", body: { archived: true } });
    expect((await api(`/api/share/${on.json.path.split("/").at(-1)}`)).status).toBe(404);
  });
});

describe("push notifications", () => {
  it("sends one push per user and one summary to admins, marks them sent, and drops dead subscriptions", async () => {
    const sent: { endpoint: string; data: string }[] = [];
    setPushSenderForTests(async (sub, data) => {
      sent.push({ endpoint: sub.endpoint, data });
      return sub.endpoint.endsWith("/dead") ? 410 : 201;
    });
    await env.DB.prepare("UPDATE notifications SET pushed_at = 1").run();
    await env.DB.prepare("UPDATE admin_alerts SET pushed_at = 1").run();
    const u = await planner();
    const admin = await loginAs({ role: "admin" });
    await env.DB.batch([
      env.DB.prepare("INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth) VALUES (?, ?, ?, 'k', 'a')").bind(`ps1_${u.id}`, u.id, `https://push.example/${u.id}`),
      env.DB.prepare("INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth) VALUES (?, ?, ?, 'k', 'a')").bind(`ps2_${u.id}`, u.id, `https://push.example/${u.id}/dead`),
      env.DB.prepare("INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth) VALUES (?, ?, ?, 'k', 'a')").bind(`ps3_${admin.id}`, admin.id, `https://push.example/${admin.id}`),
      env.DB.prepare("INSERT INTO notifications (id, user_id, type, title) VALUES (?, ?, 't', 'Old'), (?, ?, 't', 'Newest')").bind(`n1_${u.id}`, u.id, `n2_${u.id}`, u.id),
      env.DB.prepare("INSERT INTO admin_alerts (id, type, detail) VALUES (?, 'new_lead', 'x')").bind(`aa_${u.id}`),
    ]);
    const r = await sendPendingPushes(env, db);
    expect(r).toMatchObject({ notifications: 2, alerts: 1, removed: 1 });
    expect(sent.filter((s) => s.endpoint.startsWith(`https://push.example/${u.id}`)).map((s) => JSON.parse(s.data).title)).toEqual(["Newest", "Newest"]);
    expect(JSON.parse(sent.find((s) => s.endpoint.endsWith(admin.id))!.data).title).toBe("Vivaha Inbox");
    expect(await env.DB.prepare("SELECT id FROM push_subscriptions WHERE id = ?").bind(`ps2_${u.id}`).first()).toBeNull();
    // Second run: nothing new to send.
    sent.length = 0;
    await sendPendingPushes(env, db);
    expect(sent).toHaveLength(0);
  });

  it("does nothing without VAPID keys", async () => {
    expect(await sendPendingPushes(env, db)).toEqual({ skipped: "no VAPID keys" });
  });
});

describe("backups and job health", () => {
  const report = (body: unknown, auth = "Bearer test-backup-secret") =>
    exports.default.fetch(`${BASE}/api/internal/backup`, { method: "POST", headers: { authorization: auth, "content-type": "application/json" }, body: JSON.stringify(body) });

  it("accepts backup reports only with the secret, and alerts on failure", async () => {
    expect((await report({ status: "ok" }, "Bearer wrong")).status).toBe(401);
    expect((await report({ status: "ok" }, "")).status).toBe(401);
    expect((await report({ status: "failed", detail: "token expired" })).status).toBe(200);
    const a = await env.DB.prepare("SELECT detail FROM admin_alerts WHERE type = 'backup_failure' ORDER BY id DESC").first();
    expect(a).toEqual({ detail: "Weekly backup failed: token expired" });
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
  });

  it("raises one alert, not one a night, when a job has not run", async () => {
    await env.DB.prepare("DELETE FROM job_runs").run();
    await checkJobHealth(db);
    await checkJobHealth(db);
    const n = await env.DB.prepare("SELECT count(*) AS n FROM admin_alerts WHERE type = 'job_failure' AND status = 'open' AND detail LIKE 'No successful run%'").first<{ n: number }>();
    expect(n?.n).toBe(1);
    await report({ status: "ok" });
    await env.DB.prepare("INSERT INTO job_runs (id, job, started_at, status) VALUES ('jr_ok', 'memory_retry', ?, 'ok')").bind(Date.now()).run();
    expect((await checkJobHealth(db)).missing).toEqual([]);
  });
});

describe("migrations on existing data", () => {
  it("keep admin alerts when the alerts table is rebuilt (migration 0003)", async () => {
    const all = env.TEST_MIGRATIONS;
    const before = all.filter((m) => !m.name.startsWith("0003"));
    const idx = all.findIndex((m) => m.name.startsWith("0003"));
    await applyD1Migrations(env.MIGRATION_DB, all.slice(0, idx));
    await env.MIGRATION_DB.prepare("INSERT INTO admin_alerts (id, type, detail) VALUES ('keep_me', 'new_lead', 'old alert')").run();
    await applyD1Migrations(env.MIGRATION_DB, all);
    expect(await env.MIGRATION_DB.prepare("SELECT detail, pushed_at FROM admin_alerts WHERE id = 'keep_me'").first()).toEqual({ detail: "old alert", pushed_at: null });
    expect(before.length).toBeGreaterThan(0);
  });
});
