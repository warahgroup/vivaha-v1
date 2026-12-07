import { applyD1Migrations, createExecutionContext, waitOnExecutionContext } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { beforeAll, describe, expect, it } from "vitest";
import worker from "../src/index";
import { api } from "./helpers";
import { installFakeAi } from "./fake-ai";

installFakeAi();
beforeAll(() => applyD1Migrations(env.DB, env.TEST_DEMO_SEED, "demo_seed_for_demo_test"));
const DEMO = { ...env, DEMO_MODE: "on", DEMO_PASSCODE: "let-me-in" };
const BASE = "http://localhost:8787";

async function call(e: object, path: string, init: { method?: string; body?: unknown; cookie?: string } = {}) {
  const ctx = createExecutionContext();
  const res = await worker.fetch(
    new Request(BASE + path, {
      method: init.method ?? "GET",
      headers: { "content-type": "application/json", origin: BASE, ...(init.cookie ? { cookie: init.cookie } : {}) },
      body: init.body ? JSON.stringify(init.body) : undefined,
    }),
    e as typeof env,
    ctx,
  );
  await waitOnExecutionContext(ctx);
  return { status: res.status, json: (await res.json().catch(() => ({}))) as Record<string, any>, cookie: res.headers.get("set-cookie")?.split(";")[0] };
}

describe("preview (demo) mode", () => {
  it("does not exist when switched off", async () => {
    expect((await api("/api/config")).json.demoMode).toBe(false);
    expect((await call(env, "/api/demo/login", { method: "POST", body: { passcode: "x", as: "family" } })).status).toBe(404);
  });

  it("needs the passcode, then logs in a demo family with example data", async () => {
    expect((await call(DEMO, "/api/config")).json.demoMode).toBe(true);
    expect((await call(DEMO, "/api/demo/login", { method: "POST", body: { passcode: "nope", as: "family" } })).status).toBe(403);
    const r = await call(DEMO, "/api/demo/login", { method: "POST", body: { passcode: "let-me-in", as: "family" } });
    expect(r.status).toBe(200);
    const dash = await call(DEMO, "/api/dashboard", { cookie: r.cookie });
    expect(dash.json.hasWedding).toBe(true);
    expect(dash.json.countdown.daysLeft).toBeGreaterThan(60);
    const msgs = await call(DEMO, "/api/chats/service:decoration/messages", { cookie: r.cookie });
    expect(msgs.json.messages.some((m: { text: string }) => m.text.includes("I like Decoration 1"))).toBe(true);
    const svc = await call(DEMO, "/api/services/decoration", { cookie: r.cookie });
    expect(svc.json.quotes).toHaveLength(1);
    const mem = await call(DEMO, "/api/memory", { cookie: r.cookie });
    expect(JSON.stringify(mem.json)).toContain("Kaveri Decor (Demo) marigold stage");

    // Reset brings it back to the start, and logging in again does not duplicate anything.
    expect((await call(DEMO, "/api/demo/reset", { method: "POST", cookie: r.cookie })).status).toBe(200);
    const again = await call(DEMO, "/api/demo/login", { method: "POST", body: { passcode: "let-me-in", as: "family" } });
    expect((await call(DEMO, "/api/services/decoration", { cookie: again.cookie })).json.quotes).toHaveLength(1);

    // Switched off: the same session is no longer accepted.
    expect((await call(env, "/api/me", { cookie: r.cookie! })).status).toBe(401);
  });

  it("gives the demo admin the admin panel", async () => {
    const r = await call(DEMO, "/api/demo/login", { method: "POST", body: { passcode: "let-me-in", as: "admin" } });
    expect(r.json.next).toBe("/admin");
    expect((await call(DEMO, "/api/admin/ping", { cookie: r.cookie })).status).toBe(200);
  });
});
