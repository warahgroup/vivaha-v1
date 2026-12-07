import { setAiProviderForTests } from "../src/ai";
import { AiBusyError, AiFailedError, type AiProvider, type AiRequest, type AiResponse } from "../src/ai/provider";

export type FakeMode = "ok" | "busy" | "fail" | "blocked";

/** A fake AI that records every request and answers by a rule you set. */
export function installFakeAi() {
  const calls: AiRequest[] = [];
  let mode: FakeMode = "ok";
  let reply: (req: AiRequest) => string = (req) => `Reply to: ${req.messages.at(-1)?.text}`;
  const provider: AiProvider = {
    async generate(req): Promise<AiResponse> {
      calls.push(req);
      if (mode === "busy") throw new AiBusyError("fake busy");
      if (mode === "fail") throw new AiFailedError("fake fail");
      if (mode === "blocked") return { text: "", blocked: true, tokensIn: 1, tokensOut: 0 };
      return { text: reply(req), blocked: false, tokensIn: 100, tokensOut: 20 };
    },
  };
  setAiProviderForTests(provider);
  return {
    calls,
    setMode: (m: FakeMode) => (mode = m),
    setReply: (fn: (req: AiRequest) => string) => (reply = fn),
    reset: () => {
      calls.length = 0;
      mode = "ok";
      reply = (req) => `Reply to: ${req.messages.at(-1)?.text}`;
    },
  };
}
