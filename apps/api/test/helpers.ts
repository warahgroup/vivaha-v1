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
