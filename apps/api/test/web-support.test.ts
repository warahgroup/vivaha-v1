import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { getAi, setAiProviderForTests } from "../src/ai";
import { ConfigError, type Env } from "../src/env";
import { api, loginAs } from "./helpers";
import { installFakeAi } from "./fake-ai";

installFakeAi();

describe("endpoints the web app needs", () => {
  it("serves public config without secrets", async () => {
    const r = await api("/api/config");
    expect(r.status).toBe(200);
    expect(Object.keys(r.json).sort()).toEqual(["demoMode", "photosEnabled", "turnstileSiteKey", "vapidPublicKey"]);
    expect(r.json.photosEnabled).toBe(true);
  });

  it("admin read endpoints work for admins only", async () => {
    const admin = await loginAs({ role: "admin" });
    const user = await loginAs();
    for (const path of ["/api/admin/services", "/api/admin/images", "/api/admin/learn/decoration", "/api/admin/leads/nope/quotes"]) {
      expect((await api(path, { cookie: user.cookie })).status).toBe(403);
      expect((await api(path, { cookie: admin.cookie })).status).toBe(200);
    }
    const svc = await api("/api/admin/services", { cookie: admin.cookie });
    expect(svc.json.services.length).toBeGreaterThanOrEqual(8);
    expect((await api("/api/admin/learn/nope", { cookie: admin.cookie })).status).toBe(404);
  });

  it("inbox items carry the customer id so staff can open them", async () => {
    const admin = await loginAs({ role: "admin" });
    const u = await loginAs();
    const w = await api("/api/wedding", { cookie: u.cookie, method: "POST" });
    await env.DB.prepare("INSERT INTO admin_alerts (id, type, wedding_id, detail) VALUES ('al_web_1', 'wrong_fact_flag', ?, 'x')").bind(w.json.wedding.id).run();
    const r = await api("/api/admin/inbox", { cookie: admin.cookie });
    expect(r.json.items.find((i: { id: string }) => i.id === "al_web_1").userId).toBe(u.id);
  });

  it("refuses the offline demo AI in production", () => {
    setAiProviderForTests(null);
    expect(() => getAi({ ...env, AI_PROVIDER: "demo", APP_ENV: "production" } as Env)).toThrow(ConfigError);
    installFakeAi();
  });
});
