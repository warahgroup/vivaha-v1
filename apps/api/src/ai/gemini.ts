import {
  AiBusyError,
  AiFailedError,
  type AiProvider,
  type AiRequest,
  type AiResponse,
  timeLeft,
} from "./provider";

export interface GeminiConfig {
  apiKey: string;
  chatModel: string;
  lightModel: string;
  /**
   * Optional Cloudflare AI Gateway base, e.g.
   * https://gateway.ai.cloudflare.com/v1/<account>/<gateway>/google-ai-studio
   * Gives logs, caching and spend limits. Falls back to Google directly.
   */
  gatewayBase?: string;
  timeoutMs?: number;
}

const LIGHT_RETRY_TIMEOUT_MS = 12_000;

const GOOGLE_BASE = "https://generativelanguage.googleapis.com";

interface GeminiResult {
  candidates?: {
    content?: { parts?: { text?: string }[] };
    finishReason?: string;
  }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
}

/** Thrown when Google says the model does not exist for this key (404), so we can try another. */
class ModelGoneError extends AiFailedError {}

export function geminiProvider(cfg: GeminiConfig): AiProvider {
  return {
    async generate(req: AiRequest): Promise<AiResponse> {
      const first = req.tier === "chat" ? cfg.chatModel : cfg.lightModel;
      try {
        return await callModel(cfg, first, req);
      } catch (e) {
        // Chat model slow or rate-limited (free tier): the light model answers instead of "busy".
        if (e instanceof AiBusyError && first !== cfg.lightModel) {
          console.error(
            JSON.stringify({
              at: "ai.gemini",
              msg: "chat model busy, using light model",
              model: first,
              reason: e.message,
            }),
          );
          return await callModel(cfg, cfg.lightModel, req, LIGHT_RETRY_TIMEOUT_MS);
        }
        // Google retires models for new keys. If the chat model is gone, the light model still answers.
        if (e instanceof ModelGoneError && first !== cfg.lightModel) {
          console.error(
            JSON.stringify({
              at: "ai.gemini",
              msg: "model unavailable, using light model",
              model: first,
            }),
          );
          return await callModel(cfg, cfg.lightModel, req);
        }
        throw e;
      }
    },
  };
}

async function callModel(
  cfg: GeminiConfig,
  model: string,
  req: AiRequest,
  timeoutMs?: number,
): Promise<AiResponse> {
  const base = cfg.gatewayBase ?? GOOGLE_BASE;
  const url = `${base}/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const body = {
    systemInstruction: { parts: [{ text: req.system }] },
    contents: req.messages.map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.text }],
    })),
    generationConfig: {
      maxOutputTokens: req.maxOutputTokens,
      ...(req.json ? { responseMimeType: "application/json" } : {}),
      // Gemini 3 thinks at "medium" by default, which made chat replies slow enough to time out.
      // "low" is accepted by every Gemini 3.x Flash and Flash-Lite model. Older models don't know it.
      ...(/^gemini-3/.test(model) ? { thinkingConfig: { thinkingLevel: "low" } } : {}),
    },
  };

  const timeout = timeLeft(req, timeoutMs ?? cfg.timeoutMs ?? 20_000);
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": cfg.apiKey,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeout),
    });
  } catch (e) {
    // Timeout or network trouble: treat as busy, the user can retry.
    throw new AiBusyError(`gemini fetch: ${(e as Error).name}`);
  }

  if (
    res.status === 429 ||
    res.status === 503 ||
    res.status === 504 ||
    res.status === 500
  ) {
    throw new AiBusyError(`gemini ${res.status}`);
  }
  if (res.status === 404) throw new ModelGoneError(`gemini 404 for ${model}`);
  if (!res.ok) throw new AiFailedError(`gemini ${res.status}`);

  const data = (await res.json()) as GeminiResult;
  const usage = {
    tokensIn: data.usageMetadata?.promptTokenCount ?? 0,
    tokensOut: data.usageMetadata?.candidatesTokenCount ?? 0,
  };
  if (data.promptFeedback?.blockReason)
    return { text: "", blocked: true, ...usage };
  const cand = data.candidates?.[0];
  if (!cand) throw new AiFailedError("gemini: no candidates");
  if (
    cand.finishReason === "SAFETY" ||
    cand.finishReason === "PROHIBITED_CONTENT"
  ) {
    return { text: "", blocked: true, ...usage };
  }
  const text = (cand.content?.parts ?? [])
    .map((p) => p.text ?? "")
    .join("")
    .trim();
  if (!text)
    throw new AiFailedError(
      `gemini: empty reply (${cand.finishReason ?? "unknown"})`,
    );
  return { text, blocked: false, ...usage };
}
