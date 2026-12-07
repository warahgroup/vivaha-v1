import { ConfigError, requireSecret, type Env } from "../env";
import { demoProvider } from "./demo";
import { demoOn } from "../demo/mode";
import { geminiProvider } from "./gemini";
import type { AiProvider } from "./provider";

let override: AiProvider | null = null;

/** Tests swap in a fake provider. Never used in production code paths. */
export function setAiProviderForTests(p: AiProvider | null) {
  override = p;
}

export function getAi(env: Env): AiProvider {
  if (override) return override;
  // Preview mode without an AI key: offline canned replies, also on the live site.
  if (demoOn(env) && !env.GEMINI_API_KEY) return demoProvider;
  if (env.AI_PROVIDER === "demo") {
    if (env.APP_ENV === "production") throw new ConfigError("AI_PROVIDER=demo is not allowed in production");
    return demoProvider;
  }
  if ((env.AI_PROVIDER ?? "gemini") !== "gemini") throw new ConfigError(`Unknown AI_PROVIDER ${env.AI_PROVIDER}`);
  return geminiProvider({
    apiKey: requireSecret(env, "GEMINI_API_KEY"),
    chatModel: env.AI_CHAT_MODEL ?? "gemini-3.5-flash-lite",
    lightModel: env.AI_LIGHT_MODEL ?? "gemini-3.5-flash-lite",
    gatewayBase: env.AI_GATEWAY_BASE || undefined,
  });
}
