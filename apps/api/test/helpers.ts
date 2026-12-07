import { env } from "cloudflare:test";

let n = 0;
/** Insert a user row the way Better Auth would. */
export async function makeUser(overrides: Partial<{ id: string; email: string; role: string }> = {}) {
  n += 1;
  const id = overrides.id ?? `u_test_${n}_${Math.random().toString(36).slice(2, 8)}`;
  const email = overrides.email ?? `${id}@example.com`;
  await env.DB.prepare("INSERT INTO users (id, name, email, role) VALUES (?, ?, ?, ?)")
    .bind(id, "Test User", email, overrides.role ?? "user")
    .run();
  return id;
}

export async function makeWedding(userId: string) {
  const id = `w_${userId}`;
  await env.DB.prepare("INSERT INTO weddings (id, owner_user_id) VALUES (?, ?)").bind(id, userId).run();
  return id;
}

/** Run a statement and return the error message, or null if it succeeded. */
export async function failure(stmt: D1PreparedStatement): Promise<string | null> {
  try {
    await stmt.run();
    return null;
  } catch (e) {
    return String((e as Error).message);
  }
}

import { exports } from "cloudflare:workers";
import { makeSignature } from "better-auth/crypto";

export const BASE = "http://localhost:8787";
// Better Auth's cookie name for an http:// base URL.
const COOKIE = "better-auth.session_token";

let s = 0;
/** A user row + a live session, returned as a ready Cookie header. */
export async function loginAs(opts: { email?: string; role?: string; status?: string; consent?: boolean } = {}) {
  s += 1;
  const id = `u_s_${s}_${Math.random().toString(36).slice(2, 8)}`;
  const token = `tok_${id}`;
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO users (id, name, email, email_verified, role, status, consent_at) VALUES (?, 'Asha', ?, 1, ?, ?, ?)",
    ).bind(id, opts.email ?? `${id}@example.com`, opts.role ?? "user", opts.status ?? "active", opts.consent === false ? null : Date.now()),
    env.DB.prepare("INSERT INTO sessions (id, token, user_id, expires_at) VALUES (?, ?, ?, ?)").bind(
      `s_${id}`,
      token,
      id,
      Date.now() + 86_400_000,
    ),
  ]);
  const signed = `${token}.${await makeSignature(token, env.BETTER_AUTH_SECRET!)}`;
  return { id, cookie: `${COOKIE}=${encodeURIComponent(signed)}` };
}

/** Call the Worker as a browser would. `body` is sent as JSON. */
export async function api(path: string, opts: { cookie?: string; method?: string; body?: unknown } = {}) {
  const headers = new Headers();
  if (opts.cookie) headers.set("cookie", opts.cookie);
  if (opts.body !== undefined) headers.set("content-type", "application/json");
  const res = await exports.default.fetch(`${BASE}${path}`, {
    method: opts.method ?? "GET",
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const json = (await res.json().catch(() => null)) as any;
  return { status: res.status, json };
}
