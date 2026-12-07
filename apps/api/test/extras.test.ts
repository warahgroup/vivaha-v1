import { applyD1Migrations } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import { sniffImage } from "../src/routes/admin/content";
import { dueDateFor } from "../src/lib/plan-templates";
import { api, BASE, loginAs } from "./helpers";
import { installFakeAi } from "./fake-ai";
import { getDb } from "../src/db/client";
import { loadVendorCards } from "../src/chat/vendorCards";

installFakeAi();
beforeAll(async () => {
  await applyD1Migrations(env.DB, env.TEST_DEMO_SEED, "demo_seed_extras_test");
  // These tests use demo vendors as fixtures; the seed switches them off where real vendors exist.
  await env.DB.prepare("UPDATE vendors SET active = 1, is_demo = 0 WHERE is_demo = 1").run();
});
const future = (days: number) => new Date(Date.now() + days * 86_400_000 + 5.5 * 3_600_000).toISOString().slice(0, 10);

async function planner(date?: string) {
  const u = await loginAs();
  await api("/api/wedding", { cookie: u.cookie, method: "POST" });
  if (date) await api("/api/wedding", { cookie: u.cookie, method: "PATCH", body: { version: 1, weddingDate: date } });
  return u;
}

describe("wedding plan", () => {
  it("asks for a date first, then builds the checklist from it", async () => {
    const u = await planner();
    expect((await api("/api/plan", { cookie: u.cookie })).json).toMatchObject({ needsDate: true, tasks: [] });
    await api("/api/wedding", { cookie: u.cookie, method: "PATCH", body: { version: 1, weddingDate: future(200) } });
    const r = await api("/api/plan", { cookie: u.cookie });
    expect(r.json.tasks).toHaveLength(12);
    expect(r.json.tasks[0]).toMatchObject({ title: "Book the mahal / venue", done: false, canDelete: false });
    expect(r.json.tasks.at(-1).title).toBe("Confirm arrival times with every vendor");
  });

  it("moves due dates when the wedding date changes, but keeps ticked tasks", async () => {
    const u = await planner(future(200));
    const first = await api("/api/plan", { cookie: u.cookie });
    const mahal = first.json.tasks.find((t: { title: string }) => t.title.startsWith("Book the mahal"));
    await api(`/api/plan/tasks/${mahal.id}`, { cookie: u.cookie, method: "PATCH", body: { done: true } });
    await api("/api/wedding", { cookie: u.cookie, method: "PATCH", body: { version: 2, weddingDate: future(300) } });
    const after = await api("/api/plan", { cookie: u.cookie });
    expect(after.json.tasks.find((t: { id: string }) => t.id === mahal.id)).toMatchObject({ done: true, dueDate: mahal.dueDate });
    const photo = after.json.tasks.find((t: { title: string }) => t.title === "Book the photographer");
    expect(photo.dueDate).toBe(dueDateFor(future(300), 120, future(0)));
  });

  it("lets the family add, tick and delete their own tasks, and switch rituals on", async () => {
    const u = await planner(future(100));
    const t = await api("/api/plan/tasks", { cookie: u.cookie, method: "POST", body: { title: "Buy silk saree", dueDate: future(30) } });
    expect(t.status).toBe(201);
    const autos = (await api("/api/plan", { cookie: u.cookie })).json.tasks.filter((x: { source: string }) => x.source === "auto");
    expect((await api(`/api/plan/tasks/${autos[0].id}`, { cookie: u.cookie, method: "DELETE" })).json.error).toBe("cannot_delete");
    expect((await api(`/api/plan/tasks/${t.json.task.id}`, { cookie: u.cookie, method: "DELETE" })).status).toBe(200);
    await api("/api/plan/rituals", { cookie: u.cookie, method: "POST", body: { enabled: true } });
    const withRituals = await api("/api/plan", { cookie: u.cookie });
    expect(withRituals.json.ritualsOn).toBe(true);
    expect(withRituals.json.tasks.some((x: { title: string }) => x.title === "Nichayathartham (engagement)")).toBe(true);
  });

  it("puts overdue planning on today, never in the past", () => {
    expect(dueDateFor("2027-01-10", 180, "2026-12-07")).toBe("2026-12-07");
    expect(dueDateFor("2027-06", 30, "2026-12-07")).toBe("2027-05-02");
  });

  it("keeps one family's tasks away from another", async () => {
    const a = await planner(future(90));
    const b = await planner(future(90));
    const task = (await api("/api/plan", { cookie: a.cookie })).json.tasks[0];
    expect((await api(`/api/plan/tasks/${task.id}`, { cookie: b.cookie, method: "PATCH", body: { done: true } })).status).toBe(404);
  });
});

describe("Learn", () => {
  it("is open to guests and shows only published articles", async () => {
    const list = await api("/api/learn");
    expect(list.status).toBe(200);
    expect(list.json.articles.length).toBe(11);
    await env.DB.prepare("INSERT INTO images (id, r2_key, service_id, caption, license) VALUES ('stk_t1', 'cld:vivaha/stock-t1', 'svc_catering', 'Banana leaf meal', 'A. Person, CC BY-SA 4.0, Wikimedia Commons')").run();
    await env.DB.prepare("UPDATE learn_articles SET image_ids_json = '[\"stk_t1\",\"gone\"]' WHERE service_id = 'svc_catering'").run();
    const withPhoto = await api("/api/learn/catering");
    // Photos come with caption and credit; ids of deleted images are dropped.
    expect(withPhoto.json.article.images).toEqual([
      { id: "stk_t1", url: "/api/images/stk_t1", caption: "Banana leaf meal", credit: "A. Person, CC BY-SA 4.0, Wikimedia Commons" },
    ]);
    const one = await api("/api/learn/catering");
    expect(one.json.article).toMatchObject({ title: "Wedding catering", chatKey: "service:catering" });
    const admin = await loginAs({ role: "admin" });
    await api("/api/admin/learn/catering", {
      cookie: admin.cookie,
      method: "PUT",
      body: { title: "Wedding catering", intro: "Draft", steps: [], faq: [], published: false },
    });
    expect((await api("/api/learn/catering")).status).toBe(404);
  });
});

describe("emergency contacts", () => {
  it("saves contacts with a WhatsApp link and checks the number", async () => {
    const u = await planner();
    expect((await api("/api/contacts", { cookie: u.cookie, method: "POST", body: { name: "Appa", relation: "Father", phone: "123" } })).json.error).toBe("bad_phone");
    const r = await api("/api/contacts", { cookie: u.cookie, method: "POST", body: { name: "Appa", relation: "Father", phone: "98400 11111" } });
    expect(r.json.contact).toMatchObject({ phone: "+919840011111", whatsappUrl: "https://wa.me/919840011111" });
  });
});

describe("notifications", () => {
  it("lists and marks notifications read, and stores a push subscription", async () => {
    const u = await planner();
    await env.DB.prepare("INSERT INTO notifications (id, user_id, type, title) VALUES (?, ?, 'test', 'Hello')").bind(`n_${u.id}`, u.id).run();
    expect((await api("/api/notifications", { cookie: u.cookie })).json.notifications[0]).toMatchObject({ title: "Hello", read: false });
    await api("/api/notifications/read", { cookie: u.cookie, method: "POST", body: {} });
    expect((await api("/api/notifications", { cookie: u.cookie })).json.notifications[0].read).toBe(true);
    const sub = { endpoint: `https://fcm.googleapis.com/fcm/send/${u.id}`, keys: { p256dh: "BKey", auth: "auth" } };
    expect((await api("/api/notifications/push", { cookie: u.cookie, method: "POST", body: sub })).status).toBe(201);
    expect((await api("/api/notifications/push", { cookie: u.cookie, method: "POST", body: { ...sub, endpoint: "http://insecure" } })).status).toBe(400);
    // Only real push services, never an arbitrary URL.
    expect((await api("/api/notifications/push", { cookie: u.cookie, method: "POST", body: { ...sub, endpoint: "https://attacker.example.com/x" } })).status).toBe(400);
    // At most 5 per person: the oldest makes room.
    for (let i = 0; i < 6; i++) {
      await api("/api/notifications/push", { cookie: u.cookie, method: "POST", body: { ...sub, endpoint: `https://fcm.googleapis.com/fcm/send/${u.id}-${i}` } });
    }
    const subs = await env.DB.prepare("SELECT count(*) AS n FROM push_subscriptions WHERE user_id = ?").bind(u.id).first<{ n: number }>();
    expect(subs!.n).toBe(5);
  });
});

describe("family share link", () => {
  it("shows names, countdown and plan only, and stops working when turned off", async () => {
    const u = await planner(future(60));
    await api("/api/wedding", { cookie: u.cookie, method: "PATCH", body: { version: 2, brideName: "Priya", groomName: "Karthik", venueText: "Secret Hall" } });
    await api("/api/plan", { cookie: u.cookie });
    const on = await api("/api/share", { cookie: u.cookie, method: "POST", body: { enabled: true } });
    const token = on.json.path.split("/").at(-1);
    const page = await api(`/api/share/${token}`);
    expect(page.status).toBe(200);
    expect(page.json).toMatchObject({ brideName: "Priya", groomName: "Karthik", daysLeft: 60 });
    expect(page.json.plan.length).toBeGreaterThan(0);
    expect(JSON.stringify(page.json)).not.toContain("Secret Hall");
    await api("/api/share", { cookie: u.cookie, method: "POST", body: { enabled: false } });
    expect((await api(`/api/share/${token}`)).status).toBe(404);
    expect((await api("/api/share/short")).status).toBe(404);
  });
});

describe("images", () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
  const upload = async (cookie: string, bytes: Uint8Array<ArrayBuffer>, extra: Record<string, string> = {}) => {
    const form = new FormData();
    form.set("file", new File([bytes as Uint8Array<ArrayBuffer>], "x.png", { type: "image/png" }));
    for (const [k, v] of Object.entries(extra)) form.set(k, v);
    const res = await exports.default.fetch(`${BASE}/api/admin/images`, { method: "POST", body: form, headers: { cookie } });
    return { status: res.status, json: (await res.json()) as any };
  };

  it("lets an admin upload a real image and shows it on the vendor card", async () => {
    const admin = await loginAs({ role: "admin" });
    const r = await upload(admin.cookie, png, { vendorId: "demo_v_deco_2", caption: "Marigold stage", isDemo: "true" });
    expect(r.status).toBe(201);
    const img = await exports.default.fetch(`${BASE}${r.json.image.url}`);
    expect(img.status).toBe(200);
    expect(img.headers.get("content-type")).toBe("image/png");
    expect(new Uint8Array(await img.arrayBuffer())).toEqual(png);
    // Families see it on the vendor's card in chat.
    const cards = await loadVendorCards(getDb(env.DB), ["demo_v_deco_2"]);
    expect(cards.get("demo_v_deco_2")!.images[0]).toMatchObject({ caption: "Marigold stage", url: r.json.image.url });
  });

  it("refuses files that are not images, whatever their name says", async () => {
    const admin = await loginAs({ role: "admin" });
    const html = new TextEncoder().encode("<script>alert(1)</script>");
    expect((await upload(admin.cookie, html)).json.error).toBe("bad_type");
    expect(sniffImage(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toEqual({ ext: "jpg", type: "image/jpeg" });
    const u = await loginAs();
    expect((await upload(u.cookie, png)).status).toBe(403);
  });
});
