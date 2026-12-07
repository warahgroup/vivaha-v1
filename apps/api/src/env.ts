/** Bindings and secrets available to the Worker. Secrets are set with `wrangler secret put`. */
export interface Env {
  DB: D1Database;
  APP_ENV: "development" | "production";
  // Secrets, added in later steps:
  BOOTSTRAP_ADMIN_EMAIL?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  BETTER_AUTH_SECRET?: string;
  GEMINI_API_KEY?: string;
  TURNSTILE_SECRET?: string;
}
