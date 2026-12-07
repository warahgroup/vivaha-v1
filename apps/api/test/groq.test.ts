import { afterEach, describe, expect, it, vi } from "vitest";
import { groqProvider, withFallback } from "../src/ai/groq";
import { AiBusyError, type AiProvider } from "../src/ai/provider";

const req = { tier: "chat" as const, system: "s", messages: [{ role: "user" as const, text: "hi" }], maxOutputTokens: 10 };
const ok = (content: string) => new Response(JSON.stringify({ choices: [{ message: { content }, finish_reason: "stop" }], usage: { prompt_tokens: 3, completion_tokens: 2 } }), { status: 200 });

describe("groq provider", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("sends system + messages and reads the reply", async () => {
    let sent: { model: string; messages: { role: string; content: string }[] } | undefined;
    vi.stubGlobal("fetch", async (_u: string, init: RequestInit) => {
      sent = JSON.parse(String(init.body));
      return ok("vanakkam");
    });
    const r = await groqProvider({ apiKey: "k", model: "m" }).generate(req);
    expect(r).toMatchObject({ text: "vanakkam", tokensIn: 3, tokensOut: 2, blocked: false });
    expect(sent?.model).toBe("m");
    expect(sent?.messages.map((m) => m.role)).toEqual(["system", "user"]);
  });

  it("429 means busy", async () => {
    vi.stubGlobal("fetch", async () => new Response("{}", { status: 429 }));
    await expect(groqProvider({ apiKey: "k", model: "m" }).generate(req)).rejects.toBeInstanceOf(AiBusyError);
  });

  it("falls back to the second provider when the first is busy", async () => {
    const busy: AiProvider = { generate: async () => { throw new AiBusyError("x"); } };
    const good: AiProvider = { generate: async () => ({ text: "backup", tokensIn: 0, tokensOut: 0, blocked: false }) };
    expect((await withFallback(busy, good, "t").generate(req)).text).toBe("backup");
  });
});
