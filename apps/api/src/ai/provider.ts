/**
 * Provider-agnostic AI layer. The rest of the app only sees `AiProvider`, so
 * moving from Gemini to OpenAI later is one new file, not a rewrite.
 */
export interface AiMessage {
  role: "user" | "assistant";
  text: string;
}

export interface AiRequest {
  system: string;
  messages: AiMessage[];
  maxOutputTokens: number;
  /** Ask for a JSON object back (used by memory extraction). */
  json?: boolean;
  /** Which model tier: "chat" for replies, "light" for background jobs. */
  tier: "chat" | "light";
}

export interface AiResponse {
  text: string;
  tokensIn: number;
  tokensOut: number;
  /** The provider refused for safety reasons. */
  blocked: boolean;
}

export interface AiProvider {
  generate(req: AiRequest): Promise<AiResponse>;
}

/** Rate limited, overloaded or timed out: the user should try again in a minute. */
export class AiBusyError extends Error {
  override name = "AiBusyError";
}

/** Anything else: bad key, bad request, unexpected response. Needs a person to look. */
export class AiFailedError extends Error {
  override name = "AiFailedError";
}
