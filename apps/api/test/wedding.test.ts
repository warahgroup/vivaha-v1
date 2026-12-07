import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { daysUntil, isPastWeddingDate, isWeddingDate, todayIST } from "../src/lib/dates";
import { api, loginAs } from "./helpers";

const future = (days: number) => new Date(Date.now() + days * 86_400_000 + 5.5 * 3_600_000).toISOString().slice(0, 10);

async function userWithWedding() {
  const u = await loginAs();
  const r = await api("/api/wedding", { cookie: u.cookie, method: "POST" });
  expect(r.status).toBe(201);
  return { ...u, wedding: r.json.wedding as { id: string; version: number } };
}

describe("starting a wedding", () => {
  it("needs privacy consent first", async () => {
    const u = await loginAs({ consent: false });
    const r = await api("/api/wedding", { cookie: u.cookie, method: "POST" });
    expect(r.status).toBe(403);
    expect(r.json.error).toBe("consent_required");
  });

  it("creates the wedding with all 11 services Not started and the main chat", async () => {
    const u = await userWithWedding();
    const r = await api("/api/wedding", { cookie: u.cookie });
    expect(r.json.services).toHaveLength(11);
    expect(r.json.services.every((s: { status: string }) => s.status === "not_started")).toBe(true);
    expect(r.json.services[0]).toMatchObject({ slug: "decoration", label: "Not started" });
    const chats = await env.DB.prepare("SELECT chat_key FROM chats WHERE wedding_id = ?").bind(u.wedding.id).all();
    expect(chats.results).toEqual([{ chat_key: "assistant" }]);
  });

  it("is idempotent, even from two devices at the same moment", async () => {
    const u = await loginAs();
    const [a, b] = await Promise.all([
      api("/api/wedding", { cookie: u.cookie, method: "POST" }),
      api("/api/wedding", { cookie: u.cookie, method: "POST" }),
    ]);
    expect(a.json.wedding.id).toBe(b.json.wedding.id);
    const n = await env.DB.prepare("SELECT count(*) AS n FROM wedding_services WHERE wedding_id = ?").bind(a.json.wedding.id).first<{ n: number }>();
    expect(n?.n).toBe(11);
  });

  it("never shows one user another user's wedding", async () => {
    const a = await userWithWedding();
    const b = await loginAs();
    const r = await api("/api/wedding", { cookie: b.cookie });
    expect(r.status).toBe(404);
    expect(JSON.stringify(r.json)).not.toContain(a.wedding.id);
  });
});

describe("editing the wedding profile", () => {
  it("saves details and copies them into wedding memory for the AI", async () => {
    const u = await userWithWedding();
    const date = future(120);
    const r = await api("/api/wedding", {
      cookie: u.cookie,
      method: "PATCH",
      body: { version: u.wedding.version, weddingDate: date, guestCount: 600, venueText: "Ponni Mandapam", budgetBand: "5l_to_10l" },
    });
    expect(r.status).toBe(200);
    expect(r.json.wedding).toMatchObject({ weddingDate: date, guestCount: 600, version: 2 });
    const facts = await env.DB.prepare("SELECT key, value_json, set_by FROM memory_facts WHERE wedding_id = ? ORDER BY key")
      .bind(u.wedding.id)
      .all();
    expect(facts.results).toEqual([
      { key: "budget", value_json: '{"band":"5l_to_10l"}', set_by: "user" },
      { key: "guest_count", value_json: "600", set_by: "user" },
      { key: "venue", value_json: '"Ponni Mandapam"', set_by: "user" },
      { key: "wedding_date", value_json: JSON.stringify(date), set_by: "user" },
    ]);
  });

  it("records the old value when a fact changes", async () => {
    const u = await userWithWedding();
    await api("/api/wedding", { cookie: u.cookie, method: "PATCH", body: { version: 1, guestCount: 400 } });
    await api("/api/wedding", { cookie: u.cookie, method: "PATCH", body: { version: 2, guestCount: 500 } });
    const ch = await env.DB.prepare("SELECT old_value_json, new_value_json FROM memory_fact_changes WHERE wedding_id = ?")
      .bind(u.wedding.id)
      .all();
    expect(ch.results).toEqual([{ old_value_json: "400", new_value_json: "500" }]);
    const f = await env.DB.prepare("SELECT version FROM memory_facts WHERE wedding_id = ?").bind(u.wedding.id).first<{ version: number }>();
    expect(f?.version).toBe(2);
  });

  it("refuses a stale edit from a second device instead of overwriting", async () => {
    const u = await userWithWedding();
    const first = await api("/api/wedding", { cookie: u.cookie, method: "PATCH", body: { version: 1, guestCount: 300 } });
    expect(first.status).toBe(200);
    const stale = await api("/api/wedding", { cookie: u.cookie, method: "PATCH", body: { version: 1, guestCount: 900 } });
    expect(stale.status).toBe(409);
    expect(stale.json).toMatchObject({ error: "changed_elsewhere", wedding: { guestCount: 300, version: 2 } });
  });

  it("explains bad and past dates", async () => {
    const u = await userWithWedding();
    expect((await api("/api/wedding", { cookie: u.cookie, method: "PATCH", body: { version: 1, weddingDate: "2027-02-30" } })).json.error).toBe("bad_date");
    expect((await api("/api/wedding", { cookie: u.cookie, method: "PATCH", body: { version: 1, weddingDate: "2020-01-10" } })).json.error).toBe("past_date");
  });

  it("accepts a month when the day is not fixed", async () => {
    const u = await userWithWedding();
    const month = future(200).slice(0, 7);
    const r = await api("/api/wedding", { cookie: u.cookie, method: "PATCH", body: { version: 1, weddingDate: month } });
    expect(r.status).toBe(200);
    const d = await api("/api/dashboard", { cookie: u.cookie });
    expect(d.json.countdown).toEqual({ date: month, daysLeft: null, monthOnly: true });
  });

  it("warns, but does not block, on a date the calendar marks to avoid", async () => {
    const u = await userWithWedding();
    const date = future(90);
    await env.DB.prepare("INSERT INTO muhurtham_days (date, kind, note) VALUES (?, 'avoid', 'Aadi month')").bind(date).run();
    const r = await api("/api/wedding", { cookie: u.cookie, method: "PATCH", body: { version: 1, weddingDate: date } });
    expect(r.status).toBe(200);
    expect(r.json.dateWarning).toBe("Aadi month");
  });

  it("rejects fields users may not set", async () => {
    const u = await userWithWedding();
    expect((await api("/api/wedding", { cookie: u.cookie, method: "PATCH", body: { version: 1, city: "Chennai" } })).status).toBe(400);
    expect((await api("/api/wedding", { cookie: u.cookie, method: "PATCH", body: { version: 1, shareToken: "x" } })).status).toBe(400);
  });
});

describe("dashboard", () => {
  it("works for guests with no personal data", async () => {
    const r = await api("/api/dashboard");
    expect(r.status).toBe(200);
    expect(r.json).toMatchObject({ loggedIn: false, hasWedding: false, nextStep: "login_to_chat" });
    expect(r.json.services).toHaveLength(11);
  });

  it("asks a logged-in user without a wedding to start planning", async () => {
    const u = await loginAs();
    expect((await api("/api/dashboard", { cookie: u.cookie })).json.nextStep).toBe("start_planning");
  });

  it("shows countdown, progress and wedding-week mode", async () => {
    const u = await userWithWedding();
    const date = future(5);
    await api("/api/wedding", { cookie: u.cookie, method: "PATCH", body: { version: 1, weddingDate: date } });
    await env.DB.prepare(
      "UPDATE wedding_services SET status = 'confirmed' WHERE wedding_id = ? AND service_id IN ('svc_mahal', 'svc_catering')",
    ).bind(u.wedding.id).run();
    const r = await api("/api/dashboard", { cookie: u.cookie });
    expect(r.json.countdown.daysLeft).toBe(5);
    expect(r.json.weddingWeek).toBe(true);
    expect(r.json.progress).toEqual({ done: 2, total: 11 });
  });
});

describe("service status", () => {
  it("can be changed only by an admin, and tells the user", async () => {
    const u = await userWithWedding();
    const admin = await loginAs({ role: "admin" });
    const path = `/api/admin/weddings/${u.wedding.id}/services/photography`;
    expect((await api(path, { cookie: u.cookie, method: "PATCH", body: { status: "confirmed" } })).status).toBe(403);
    expect((await api(path, { cookie: admin.cookie, method: "PATCH", body: { status: "maybe" } })).status).toBe(400);
    const ok = await api(path, { cookie: admin.cookie, method: "PATCH", body: { status: "confirmed" } });
    expect(ok.json).toEqual({ status: "confirmed", changed: true });

    const d = await api("/api/dashboard", { cookie: u.cookie });
    expect(d.json.services.find((s: { slug: string }) => s.slug === "photography")).toMatchObject({ status: "confirmed", label: "Confirmed" });
    expect(d.json.unreadNotifications).toBe(1);
    const audit = await env.DB.prepare("SELECT actor_id, before_json, after_json FROM audit_log WHERE action = 'service_status' AND actor_id = ?")
      .bind(admin.id)
      .first();
    expect(audit).toEqual({ actor_id: admin.id, before_json: '{"status":"not_started"}', after_json: '{"status":"confirmed"}' });
  });
});

describe("dates in India time", () => {
  it("count days from today in IST", () => {
    // 2026-12-07 20:00 UTC is already 2026-12-08 in India.
    const t = Date.parse("2026-12-07T20:00:00Z");
    expect(todayIST(t)).toBe("2026-12-08");
    expect(daysUntil("2026-12-10", t)).toBe(2);
    expect(isWeddingDate("2027-02")).toBe(true);
    expect(isWeddingDate("2027-13")).toBe(false);
    expect(isPastWeddingDate("2026-12", t)).toBe(false);
    expect(isPastWeddingDate("2026-12-07", t)).toBe(true);
  });
});
