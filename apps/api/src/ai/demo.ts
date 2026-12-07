import type { AiProvider } from "./provider";

/**
 * Offline stand-in for local development without an AI key (AI_PROVIDER=demo).
 * Refused in production by getAi. It never calls the network.
 */
export const demoProvider: AiProvider = {
  async generate(req) {
    if (req.json) return { text: '{"facts":[]}', tokensIn: 0, tokensOut: 0, blocked: false };
    if (req.tier === "light") return { text: "Demo summary.", tokensIn: 0, tokensOut: 0, blocked: false };
    const last = req.messages[req.messages.length - 1]?.text ?? "";
    return {
      text: `(Demo reply, no AI key set.) You said: "${last.slice(0, 200)}". With a real AI key, Vivaha answers here.`,
      tokensIn: 0,
      tokensOut: 0,
      blocked: false,
    };
  },
};
