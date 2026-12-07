import type { Env } from "../env";

/**
 * The bootstrap admin is the one Google account named in the BOOTSTRAP_ADMIN_EMAIL
 * secret. It must be a Google-verified email. Other admins are added by an admin.
 */
export function isBootstrapAdmin(env: Env, email: string | null | undefined, emailVerified: boolean): boolean {
  const boot = env.BOOTSTRAP_ADMIN_EMAIL?.trim().toLowerCase();
  if (!boot || !email || !emailVerified) return false;
  return email.trim().toLowerCase() === boot;
}
