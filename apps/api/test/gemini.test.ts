import { afterEach, describe, expect, it, vi } from "vitest";
import { geminiProvider } from "../src/ai/gemini";
import { AiFailedError } from "../src/ai/provider";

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
});
