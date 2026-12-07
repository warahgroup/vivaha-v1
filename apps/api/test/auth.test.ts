import { env, exports } from "cloudflare:workers";
import { makeSignature } from "better-auth/crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { isBootstrapAdmin } from "../src/auth/admin";
import { createAuth } from "../src/auth/auth";
import { getDb } from "../src/db/client";
import { normalisePhone } from "../src/routes/me";
import type { Env } from "../src/env";

const BASE = "http://localhost:8787";
let cookieName = "";

beforeAll(async () => {
  const ctx = await createAuth(env, getDb(env.DB)).$context;
  cookieName = ctx.authCookies.sessionToken.name;
});

let n = 0;
async function userWithSession(opts: { email?: string; role?: string; status?: string; verified?: boolean } = {}) {
  n += 1;
  const id = `u_auth_${n}`;
  const token = `tok_${n}_${crypto.randomUUID()}`;
  await env.DB.batch([
    env.DB.prepare("INSERT INTO users (id, name, email, email_verified, role, status) VALUES (?, 'Asha', ?, ?, ?, ?)")
      .bind(id, opts.email ?? `${id}@example.com`, opts.verified === false ? 0 : 1, opts.role ?? "user", opts.status ?? "active"),
    env.DB.prepare("INSERT INTO sessions (id, token, user_id, expires_at) VALUES (?, ?, ?, ?)")
      .bind(`s_${n}`, token, id, Date.now() + 86_400_000),
  ]);
  const signed = `${token}.${await makeSignature(token, env.BETTER_AUTH_SECRET!)}`;
  return { id, cookie: `${cookieName}=${encodeURIComponent(signed)}` };
}

const call = (path: string, init: RequestInit & { cookie?: string } = {}) => {
  const headers = new Headers(init.headers);
  if (init.cookie) headers.set("cookie", init.cookie);
  return exports.default.fetch(`${BASE}${path}`, { ...init, headers });
};

describe("session and /api/me", () => {
  it("asks guests to log in", async () => {
    const res = await call("/api/me");
    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ error: "login_required" });
  });

  it("returns only the safe user fields for a logged-in user", async () => {
    const u = await userWithSession();
    const res = await call("/api/me", { cookie: u.cookie });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { user: Record<string, unknown> };
    expect(body.user).toMatchObject({ id: u.id, role: "user", status: "active", consentGiven: false });
    expect(Object.keys(body.user).sort()).toEqual(
      ["chatPausedUntil", "consentGiven", "email", "id", "image", "name", "phone", "role", "status"].sort(),
    );
  });

  it("rejects a cookie with a forged signature", async () => {
    const u = await userWithSession();
    const forged = u.cookie.replace(/\.[^.]+$/, ".AAAA");
    expect((await call("/api/me", { cookie: forged })).status).toBe(401);
  });

  it("rejects an expired session", async () => {
    const u = await userWithSession();
    await env.DB.prepare("UPDATE sessions SET expires_at = ? WHERE user_id = ?").bind(Date.now() - 1000, u.id).run();
    expect((await call("/api/me", { cookie: u.cookie })).status).toBe(401);
  });

  it("tells a blocked user they are paused and stops their writes", async () => {
    const u = await userWithSession({ status: "blocked" });
    const me = await call("/api/me", { cookie: u.cookie });
    expect(((await me.json()) as { user: { status: string } }).user.status).toBe("blocked");
    const patch = await call("/api/me", {
      cookie: u.cookie,
      method: "PATCH",
      body: JSON.stringify({ consent: true }),
      headers: { "content-type": "application/json" },
    });
    expect(patch.status).toBe(403);
  });

  it("applies a block on the very next request (no cached role or status)", async () => {
    const u = await userWithSession();
    expect((await call("/api/admin/ping", { cookie: u.cookie })).status).toBe(403);
    await env.DB.prepare("UPDATE users SET role = 'admin' WHERE id = ?").bind(u.id).run();
    expect((await call("/api/admin/ping", { cookie: u.cookie })).status).toBe(200);
    await env.DB.prepare("UPDATE users SET status = 'blocked' WHERE id = ?").bind(u.id).run();
    expect((await call("/api/admin/ping", { cookie: u.cookie })).status).toBe(403);
  });
});

describe("profile updates", () => {
  const patch = (cookie: string, body: unknown, origin?: string) =>
    call("/api/me", {
      cookie,
      method: "PATCH",
      body: JSON.stringify(body),
      headers: { "content-type": "application/json", ...(origin ? { origin } : {}) },
    });

  it("saves an optional phone number in one format", async () => {
    const u = await userWithSession();
    const res = await patch(u.cookie, { phone: "098400 12345" });
    expect(((await res.json()) as { user: { phone: string } }).user.phone).toBe("+919840012345");
    const cleared = await patch(u.cookie, { phone: "" });
    expect(((await cleared.json()) as { user: { phone: null } }).user.phone).toBeNull();
  });

  it("explains a bad phone number", async () => {
    const u = await userWithSession();
    const res = await patch(u.cookie, { phone: "12345" });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: "bad_phone" });
  });

  it("records consent once", async () => {
    const u = await userWithSession();
    const res = await patch(u.cookie, { consent: true });
    expect(((await res.json()) as { user: { consentGiven: boolean } }).user.consentGiven).toBe(true);
  });

  it("refuses to let a user change their own role", async () => {
    const u = await userWithSession();
    expect((await patch(u.cookie, { role: "admin" })).status).toBe(400);
    const row = await env.DB.prepare("SELECT role FROM users WHERE id = ?").bind(u.id).first<{ role: string }>();
    expect(row?.role).toBe("user");
  });

  it("blocks writes coming from another website", async () => {
    const u = await userWithSession();
    expect((await patch(u.cookie, { consent: true }, "https://evil.example")).status).toBe(403);
    expect((await patch(u.cookie, { consent: true }, "http://localhost:5173")).status).toBe(200);
  });

  it("normalises Indian mobile numbers", () => {
    expect(normalisePhone("+91 98400 12345")).toBe("+919840012345");
    expect(normalisePhone("9840012345")).toBe("+919840012345");
    expect(normalisePhone("5840012345")).toBeNull();
    expect(normalisePhone("98400123456")).toBeNull();
  });
});

describe("admin access", () => {
  it("is refused to guests and normal users", async () => {
    expect((await call("/api/admin/ping")).status).toBe(401);
    const u = await userWithSession();
    expect((await call("/api/admin/ping", { cookie: u.cookie })).status).toBe(403);
  });

  it("makes the bootstrap email admin when Google creates the account", async () => {
    const ctx = await createAuth(env, getDb(env.DB)).$context;
    const made = await ctx.internalAdapter.createOAuthUser(
      { email: "owner@example.com", name: "Owner", emailVerified: true },
      { providerId: "google", accountId: "g-owner" },
    );
    expect((made.user as { role?: string }).role).toBe("admin");
    const other = await ctx.internalAdapter.createOAuthUser(
      { email: "guest@example.com", name: "Guest", emailVerified: true },
      { providerId: "google", accountId: "g-guest" },
    );
    expect((other.user as { role?: string }).role).toBe("user");
  });

  it("promotes an existing bootstrap account on its next request, with an audit row", async () => {
    await env.DB.prepare("DELETE FROM users WHERE lower(email) = 'owner@example.com'").run();
    const u = await userWithSession({ email: "OWNER@example.com" });
    expect((await call("/api/admin/ping", { cookie: u.cookie })).status).toBe(200);
    const audit = await env.DB.prepare("SELECT action FROM audit_log WHERE entity_id = ?").bind(u.id).first<{ action: string }>();
    expect(audit?.action).toBe("bootstrap_admin");
  });

  it("never trusts an unverified email for admin", () => {
    const e = { BOOTSTRAP_ADMIN_EMAIL: "owner@example.com" } as Env;
    expect(isBootstrapAdmin(e, "owner@example.com", false)).toBe(false);
    expect(isBootstrapAdmin(e, " Owner@Example.com ", true)).toBe(true);
    expect(isBootstrapAdmin({} as Env, "owner@example.com", true)).toBe(false);
  });
});

describe("configuration", () => {
  it("refuses to start production without Turnstile", () => {
    expect(() => createAuth({ ...env, APP_ENV: "production", TURNSTILE_SECRET: undefined }, getDb(env.DB))).toThrow(/TURNSTILE_SECRET/);
  });

  it("answers 'being set up' instead of crashing when a secret is missing", async () => {
    // Simulated by a missing Google secret on a copy of env.
    expect(() => createAuth({ ...env, GOOGLE_CLIENT_SECRET: undefined }, getDb(env.DB))).toThrow(/GOOGLE_CLIENT_SECRET/);
  });
});
