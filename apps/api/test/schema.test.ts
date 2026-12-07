import { env, exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { applyD1Migrations } from "cloudflare:test";
import { failure, makeUser, makeWedding } from "./helpers";

const db = () => env.DB;

describe("migrations", () => {
  it("create all 30 tables", async () => {
    const { results } = await db()
      .prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> 'd1_migrations'")
      .all<{ n: number }>();
    expect(results[0]?.n).toBe(30);
  });

  it("seed the 8 core services plus videography, saree draping & mehndi, and planning", async () => {
    const { results } = await db().prepare("SELECT slug FROM services ORDER BY sort").all<{ slug: string }>();
    expect(results.map((r) => r.slug)).toEqual([
      "decoration", "photography", "videography", "catering", "dj", "mahal", "makeup", "bridal_care", "transport", "return_gifts", "planning",
    ]);
  });

  it("load the real vendors with phones admin-only and not yet contacted, except the owner's own", async () => {
    const v = await db()
      .prepare("SELECT count(*) AS n, sum(partner_status = 'not_contacted') AS nc, sum(is_demo) AS demo FROM vendors")
      .first<{ n: number; nc: number; demo: number }>();
    expect(v).toEqual({ n: 33, nc: 32, demo: 0 });
    const own = await db().prepare("SELECT partner_status FROM vendors WHERE id = 'v_tnp_sivam'").first<{ partner_status: string }>();
    expect(own?.partner_status).toBe("partner");
  });

  it("enforce foreign keys", async () => {
    const r = await db().prepare("PRAGMA foreign_keys").first<{ foreign_keys: number }>();
    expect(r?.foreign_keys).toBe(1);
  });
});

describe("demo seed", () => {
  it("adds 2 demo vendors per service and a Learn article each, and is safe to run twice", async () => {
    await applyD1Migrations(db(), env.TEST_DEMO_SEED, "demo_seed_1");
    await applyD1Migrations(db(), env.TEST_DEMO_SEED, "demo_seed_2");
    const v = await db()
      .prepare("SELECT count(*) AS n, sum(is_demo) AS demo, sum(phone IS NOT NULL) AS phones FROM vendors WHERE is_demo = 1")
      .first<{ n: number; demo: number; phones: number }>();
    expect(v).toEqual({ n: 16, demo: 16, phones: 0 });
    const perService = await db()
      .prepare("SELECT count(DISTINCT service_id) AS s FROM vendors WHERE is_demo = 1")
      .first<{ s: number }>();
    expect(perService?.s).toBe(8);
    const named = await db()
      .prepare("SELECT count(*) AS n FROM vendors WHERE is_demo = 1 AND name NOT LIKE '%(Demo)'")
      .first<{ n: number }>();
    expect(named?.n).toBe(0);
    const learn = await db().prepare("SELECT count(*) AS n FROM learn_articles").first<{ n: number }>();
    expect(learn?.n).toBe(11);
    // Where real vendors exist, demo ones are switched off; DJ, transport and return gifts keep theirs.
    const on = await db().prepare("SELECT group_concat(DISTINCT service_id) AS s FROM vendors WHERE is_demo = 1 AND active = 1").first<{ s: string }>();
    expect(on?.s.split(",").sort()).toEqual(["svc_dj", "svc_return_gifts", "svc_transport"]);
  });
});

describe("wedding rules", () => {
  it("allow only one wedding per account", async () => {
    const u = await makeUser();
    await makeWedding(u);
    const err = await failure(
      db().prepare("INSERT INTO weddings (id, owner_user_id) VALUES ('w_second', ?)").bind(u),
    );
    expect(err).toMatch(/UNIQUE/);
  });

  it("keep V1 to Thanjavur", async () => {
    const u = await makeUser();
    const err = await failure(
      db().prepare("INSERT INTO weddings (id, owner_user_id, city) VALUES ('w_chennai', ?, 'Chennai')").bind(u),
    );
    expect(err).toMatch(/CHECK/);
  });

  it("reject unknown service statuses and roles", async () => {
    const u = await makeUser();
    const w = await makeWedding(u);
    expect(
      await failure(
        db()
          .prepare("INSERT INTO wedding_services (id, wedding_id, service_id, status) VALUES ('ws1', ?, 'svc_dj', 'paid_maybe')")
          .bind(w),
      ),
    ).toMatch(/CHECK/);
    expect(
      await failure(db().prepare("UPDATE users SET role = 'superadmin' WHERE id = ?").bind(u)),
    ).toMatch(/CHECK/);
  });

  it("delete everything a wedding owns when the account is deleted", async () => {
    const u = await makeUser();
    const w = await makeWedding(u);
    await db().batch([
      db().prepare("INSERT INTO chats (id, wedding_id, kind, chat_key) VALUES ('c_del', ?, 'assistant', 'assistant')").bind(w),
      db().prepare("INSERT INTO messages (id, chat_id, wedding_id, role, text, client_msg_id) VALUES ('m_del', 'c_del', ?, 'user', 'hello', 'cm1')").bind(w),
      db().prepare("INSERT INTO memory_facts (id, wedding_id, scope, key, value_json, set_by) VALUES ('f_del', ?, 'wedding', 'guest_count', '500', 'ai')").bind(w),
    ]);
    await db().prepare("DELETE FROM users WHERE id = ?").bind(u).run();
    for (const t of ["weddings", "chats", "messages", "memory_facts"]) {
      const r = await db().prepare(`SELECT count(*) AS n FROM ${t} WHERE id IN ('${w}', 'c_del', 'm_del', 'f_del')`).first<{ n: number }>();
      expect(r?.n, t).toBe(0);
    }
  });
});

describe("chat and memory rules", () => {
  it("allow one assistant chat and one chat per service per wedding", async () => {
    const u = await makeUser();
    const w = await makeWedding(u);
    await db().prepare("INSERT INTO chats (id, wedding_id, kind, chat_key) VALUES ('c_a1', ?, 'assistant', 'assistant')").bind(w).run();
    expect(
      await failure(db().prepare("INSERT INTO chats (id, wedding_id, kind, chat_key) VALUES ('c_a2', ?, 'assistant', 'assistant')").bind(w)),
    ).toMatch(/UNIQUE/);
    expect(
      await failure(db().prepare("INSERT INTO chats (id, wedding_id, kind, chat_key) VALUES ('c_s0', ?, 'service', 'service:dj')").bind(w)),
    ).toMatch(/CHECK/);
  });

  it("make a repeated client message id a duplicate, not a second message", async () => {
    const u = await makeUser();
    const w = await makeWedding(u);
    await db().prepare("INSERT INTO chats (id, wedding_id, kind, chat_key) VALUES ('c_dup', ?, 'assistant', 'assistant')").bind(w).run();
    const ins = () =>
      db().prepare("INSERT INTO messages (chat_id, id, wedding_id, role, text, client_msg_id) VALUES ('c_dup', ?, ?, 'user', 'hi', 'same')").bind(crypto.randomUUID(), w);
    await ins().run();
    expect(await failure(ins())).toMatch(/UNIQUE/);
  });

  it("start every user message as pending extraction", async () => {
    const u = await makeUser();
    const w = await makeWedding(u);
    await db().prepare("INSERT INTO chats (id, wedding_id, kind, chat_key) VALUES ('c_pe', ?, 'assistant', 'assistant')").bind(w).run();
    await db().prepare("INSERT INTO messages (id, chat_id, wedding_id, role, text, client_msg_id) VALUES ('m_pe', 'c_pe', ?, 'user', 'budget 5 lakh', 'x1')").bind(w).run();
    const m = await db().prepare("SELECT extract_status, extract_attempts, ai_status FROM messages WHERE id = 'm_pe'").first();
    expect(m).toEqual({ extract_status: "pending", extract_attempts: 0, ai_status: "pending" });
  });

  it("keep one fact row per key and refuse invalid JSON", async () => {
    const u = await makeUser();
    const w = await makeWedding(u);
    await db().prepare("INSERT INTO memory_facts (id, wedding_id, scope, key, value_json, set_by) VALUES ('f1', ?, 'decoration', 'liked_samples', '[\"Decoration 1\"]', 'ai')").bind(w).run();
    expect(
      await failure(db().prepare("INSERT INTO memory_facts (id, wedding_id, scope, key, value_json, set_by) VALUES ('f2', ?, 'decoration', 'liked_samples', '[]', 'ai')").bind(w)),
    ).toMatch(/UNIQUE/);
    expect(
      await failure(db().prepare("INSERT INTO memory_facts (id, wedding_id, scope, key, value_json, set_by) VALUES ('f3', ?, 'wedding', 'venue', 'not json', 'ai')").bind(w)),
    ).toMatch(/CHECK/);
  });
});

describe("leads", () => {
  it("cannot be created without consent", async () => {
    await applyD1Migrations(db(), env.TEST_DEMO_SEED, "demo_seed_leads");
    const u = await makeUser();
    const w = await makeWedding(u);
    expect(
      await failure(
        db().prepare("INSERT INTO leads (id, wedding_id, service_id, vendor_id) VALUES ('l1', ?, 'svc_decoration', 'demo_v_deco_1')").bind(w),
      ),
    ).toMatch(/NOT NULL/);
  });
});

describe("API", () => {
  it("answers the health check with the database up", async () => {
    const res = await exports.default.fetch("http://x/api/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, env: "development" });
  });

  it("returns JSON 404 for unknown routes", async () => {
    const res = await exports.default.fetch("http://x/api/nope");
    expect(res.status).toBe(404);
  });
});
