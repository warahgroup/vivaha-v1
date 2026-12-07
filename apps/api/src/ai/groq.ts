import {
  AiBusyError,
  AiFailedError,
  type AiProvider,
  type AiRequest,
  type AiResponse,
  timeLeft,
} from "./provider";

/** Groq: OpenAI-style chat API with a free plan. Used for chat replies when GROQ_API_KEY is set. */
export interface GroqConfig {
  apiKey: string;
  model: string;
  timeoutMs?: number;
}

const URL = "https://api.groq.com/openai/v1/chat/completions";

interface GroqResult {
  choices?: { message?: { content?: string | null }; finish_reason?: string }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
}

export function groqProvider(cfg: GroqConfig): AiProvider {
  return {
    async generate(req: AiRequest): Promise<AiResponse> {
      const body = {
        model: cfg.model,
        messages: [
          { role: "system", content: req.system },
          ...req.messages.map((m) => ({ role: m.role, content: m.text })),
        ],
        max_completion_tokens: req.maxOutputTokens,
        ...(req.json ? { response_format: { type: "json_object" } } : {}),
        // gpt-oss models think before answering; "low" keeps replies fast and leaves tokens for the answer.
        ...(cfg.model.startsWith("openai/gpt-oss") ? { reasoning_effort: "low" } : {}),
      };
      const timeout = timeLeft(req, cfg.timeoutMs ?? 15_000);
      let res: Response;
      try {
        res = await fetch(URL, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${cfg.apiKey}` },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(timeout),
        });
      } catch (e) {
        throw new AiBusyError(`groq fetch: ${(e as Error).name}`);
      }
      if (res.status === 429 || res.status >= 500) throw new AiBusyError(`groq ${res.status}`);
      if (!res.ok) throw new AiFailedError(`groq ${res.status}`);
      const data = (await res.json()) as GroqResult;
      const choice = data.choices?.[0];
      const usage = { tokensIn: data.usage?.prompt_tokens ?? 0, tokensOut: data.usage?.completion_tokens ?? 0 };
      if (choice?.finish_reason === "content_filter") return { text: "", blocked: true, ...usage };
      const text = (choice?.message?.content ?? "").trim();
      if (!text) throw new AiFailedError(`groq: empty reply (${choice?.finish_reason ?? "unknown"})`);
      return { text, blocked: false, ...usage };
    },
  };
}

/** Try the first provider; if it is busy or fails, the second one answers. */
export function withFallback(first: AiProvider, second: AiProvider, label: string): AiProvider {
  return {
    async generate(req) {
      try {
        return await first.generate(req);
      } catch (e) {
        if (!(e instanceof AiBusyError || e instanceof AiFailedError)) throw e;
        console.error(JSON.stringify({ at: "ai.fallback", msg: `${label} failed, using backup`, reason: (e as Error).message }));
        return await second.generate(req);
      }
    },
  };
}
