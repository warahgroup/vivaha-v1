import { afterEach, describe, expect, it, vi } from "vitest";
import { geminiProvider } from "../src/ai/gemini";
import { AiBusyError, AiFailedError } from "../src/ai/provider";

const ok = (text: string) =>
  new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text }] }, finishReason: "STOP" }] }), { status: 200 });
const req = { tier: "chat" as const, system: "s", messages: [{ role: "user" as const, text: "hi" }], maxOutputTokens: 10 };
const cfg = { apiKey: "k", chatModel: "big-model", lightModel: "small-model" };

describe("gemini provider", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("falls back to the light model when the chat model is gone (404)", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      urls.push(url);
      return url.includes("big-model") ? new Response("{}", { status: 404 }) : ok("hello");
    });
    const r = await geminiProvider(cfg).generate(req);
    expect(r.text).toBe("hello");
    expect(urls.map((u) => u.split("/models/")[1])).toEqual(["big-model:generateContent", "small-model:generateContent"]);
  });

  it("does not retry other errors", async () => {
    let n = 0;
    vi.stubGlobal("fetch", async () => {
      n++;
      return new Response("{}", { status: 400 });
    });
    await expect(geminiProvider(cfg).generate(req)).rejects.toBeInstanceOf(AiFailedError);
    expect(n).toBe(1);
  });

  it("answers with the light model when the chat model is busy (429)", async () => {
    const urls: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      urls.push(url);
      return url.includes("big-model") ? new Response("{}", { status: 429 }) : ok("quick");
    });
    const r = await geminiProvider(cfg).generate(req);
    expect(r.text).toBe("quick");
    expect(urls).toHaveLength(2);
  });

  it("still says busy when both models are busy", async () => {
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 503 }));
    await expect(geminiProvider(cfg).generate(req)).rejects.toBeInstanceOf(AiBusyError);
  });

  it("asks Gemini 3 models for low thinking, and older models for nothing", async () => {
    const bodies: Record<string, unknown> = {};
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      bodies[url.split("/models/")[1] ?? ""] = JSON.parse(String(init.body)).generationConfig.thinkingConfig;
      return ok("x");
    });
    await geminiProvider({ ...cfg, chatModel: "gemini-3.6-flash" }).generate(req);
    await geminiProvider({ ...cfg, chatModel: "gemini-2.5-flash" }).generate(req);
    expect(bodies["gemini-3.6-flash:generateContent"]).toEqual({ thinkingLevel: "low" });
    expect(bodies["gemini-2.5-flash:generateContent"]).toBeUndefined();
  });
});
