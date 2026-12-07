/** Bindings, vars and secrets available to the Worker. Secrets are set with `wrangler secret put`. */
export interface Env {
  DB: D1Database;
  /** Sample images (private bucket, served through /api/images). */
  /** Missing until R2 is enabled on the Cloudflare account: photo upload is then switched off. */
  IMAGES?: R2Bucket;
  APP_ENV: "development" | "production";
  /** Public URL of the API, e.g. https://vivaha-api.<account>.workers.dev */
  BETTER_AUTH_URL: string;
  /** Origin of the web app, allowed to call the API with cookies. */
  WEB_ORIGIN: string;
  /** "gemini" for now. */
  AI_PROVIDER?: string;
  AI_CHAT_MODEL?: string;
  AI_LIGHT_MODEL?: string;
  /** Optional Cloudflare AI Gateway base URL for the provider. */
  AI_GATEWAY_BASE?: string;
  /** "on" turns on preview mode (dummy login, offline AI if no key). Needs DEMO_PASSCODE too. Turn off before launch. */
  DEMO_MODE?: string;
  /** Photo storage while R2 is off: cloudinary://<api_key>:<api_secret>@<cloud_name> (secret). */
  CLOUDINARY_URL?: string;
  DEMO_PASSCODE?: string;
  // ---- secrets ----
  /** Google account that becomes admin on first login (warahgroup@gmail.com). */
  BOOTSTRAP_ADMIN_EMAIL?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** Random 32+ character string that signs session cookies. */
  BETTER_AUTH_SECRET?: string;
  GEMINI_API_KEY?: string;
  GROQ_API_KEY?: string;
  GROQ_MODEL?: string;
  /** Web Push (VAPID). Public key is also given to the browser. */
  VAPID_PUBLIC_KEY?: string;
  VAPID_PRIVATE_KEY?: string;
  /** e.g. "mailto:warahgroup@gmail.com" */
  VAPID_SUBJECT?: string;
  /** Shared secret the weekly backup job uses to report its result. */
  BACKUP_WEBHOOK_SECRET?: string;
  /** Turnstile secret. Required in production. */
  TURNSTILE_SECRET?: string;
  /** Public Turnstile site key (a plain var, not a secret). */
  TURNSTILE_SITE_KEY?: string;
}

/** Throws early with a clear message when a required secret is missing. */
export function requireSecret(env: Env, name: keyof Env): string {
  const v = env[name];
  if (typeof v !== "string" || v.length === 0) {
    throw new ConfigError(`Missing secret ${String(name)}. Set it with: wrangler secret put ${String(name)}`);
  }
  return v;
}

export class ConfigError extends Error {
  override name = "ConfigError";
}
