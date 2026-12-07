import { AiBusyError, AiFailedError, type AiProvider, type AiRequest, type AiResponse } from "./provider";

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

const GOOGLE_BASE = "https://generativelanguage.googleapis.com";

interface GeminiResult {
  candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
}

export function geminiProvider(cfg: GeminiConfig): AiProvider {
  return {
    async generate(req: AiRequest): Promise<AiResponse> {
      const model = req.tier === "chat" ? cfg.chatModel : cfg.lightModel;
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
        },
      };

      let res: Response;
      try {
        res = await fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": cfg.apiKey },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(cfg.timeoutMs ?? 25_000),
        });
      } catch (e) {
        // Timeout or network trouble: treat as busy, the user can retry.
        throw new AiBusyError(`gemini fetch: ${(e as Error).name}`);
      }

      if (res.status === 429 || res.status === 503 || res.status === 504 || res.status === 500) {
        throw new AiBusyError(`gemini ${res.status}`);
      }
      if (!res.ok) throw new AiFailedError(`gemini ${res.status}`);

      const data = (await res.json()) as GeminiResult;
      const usage = { tokensIn: data.usageMetadata?.promptTokenCount ?? 0, tokensOut: data.usageMetadata?.candidatesTokenCount ?? 0 };
      if (data.promptFeedback?.blockReason) return { text: "", blocked: true, ...usage };
      const cand = data.candidates?.[0];
      if (!cand) throw new AiFailedError("gemini: no candidates");
      if (cand.finishReason === "SAFETY" || cand.finishReason === "PROHIBITED_CONTENT") {
        return { text: "", blocked: true, ...usage };
      }
      const text = (cand.content?.parts ?? []).map((p) => p.text ?? "").join("").trim();
      if (!text) throw new AiFailedError(`gemini: empty reply (${cand.finishReason ?? "unknown"})`);
      return { text, blocked: false, ...usage };
    },
  };
}
