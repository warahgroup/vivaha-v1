import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { captcha } from "better-auth/plugins";
import type { Db } from "../db/client";
import { accounts, sessions, users, verifications } from "../db/schema";
import { ConfigError, requireSecret, type Env } from "../env";
import { isBootstrapAdmin } from "./admin";
import { demoOn } from "../demo/mode";

const DAY = 60 * 60 * 24;

/**
 * Better Auth, Google only. Built per request because Workers hand us env per request.
 * Nothing user-controlled can set role or status: those fields are `input: false`.
 */
export function createAuth(env: Env, db: Db) {
  const turnstileSecret = env.TURNSTILE_SECRET;
  // In preview mode Google may not be set up yet: placeholders keep demo sessions working; Google login just fails.
  const demo = demoOn(env);
  const googleId = demo && !env.GOOGLE_CLIENT_ID ? "not-configured" : requireSecret(env, "GOOGLE_CLIENT_ID");
  const googleSecret = demo && !env.GOOGLE_CLIENT_SECRET ? "not-configured" : requireSecret(env, "GOOGLE_CLIENT_SECRET");
  if (env.APP_ENV === "production" && !turnstileSecret && !demo) {
    throw new ConfigError("Missing secret TURNSTILE_SECRET (required in production)");
  }

  return betterAuth({
    appName: "Vivaha",
    baseURL: env.BETTER_AUTH_URL,
    basePath: "/api/auth",
    secret: requireSecret(env, "BETTER_AUTH_SECRET"),
    trustedOrigins: [env.WEB_ORIGIN],
    database: drizzleAdapter(db, {
      provider: "sqlite",
      schema: { user: users, session: sessions, account: accounts, verification: verifications },
    }),
    emailAndPassword: { enabled: false },
    socialProviders: {
      google: {
        clientId: googleId,
        clientSecret: googleSecret,
        prompt: "select_account",
      },
    },
    user: {
      additionalFields: {
        role: { type: "string", input: false, defaultValue: "user", required: false },
        status: { type: "string", input: false, defaultValue: "active", required: false },
      },
    },
    session: {
      expiresIn: 30 * DAY,
      updateAge: DAY,
      // No cookie cache: role and status are read fresh from D1 on every request.
      cookieCache: { enabled: false },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => ({
            data: {
              ...user,
              role: isBootstrapAdmin(env, user.email, Boolean(user.emailVerified)) ? "admin" : "user",
              status: "active",
            },
          }),
        },
      },
    },
    plugins: turnstileSecret
      ? [
          captcha({
            provider: "cloudflare-turnstile",
            secretKey: turnstileSecret,
            endpoints: ["/sign-in/social"],
          }),
        ]
      : [],
  });
}

export type Auth = ReturnType<typeof createAuth>;
