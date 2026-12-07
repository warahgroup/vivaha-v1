import type { Env } from "../env";

/** Demo users live on this reserved domain, so they can never clash with a real Google account. */
export const DEMO_EMAIL_DOMAIN = "@demo.vivaha.invalid";

/** Preview mode is on only when switched on AND a passcode is set. */
export function demoOn(env: Env) {
  return env.DEMO_MODE === "on" && Boolean(env.DEMO_PASSCODE);
}

export function isDemoEmail(email: string) {
  return email.endsWith(DEMO_EMAIL_DOMAIN);
}
