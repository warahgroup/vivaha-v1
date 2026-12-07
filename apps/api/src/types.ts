import type { Db } from "./db/client";
import type { users } from "./db/schema";
import type { Env } from "./env";

export type UserRow = typeof users.$inferSelect;

export interface AppVars {
  db: Db;
  /** The logged-in user, read fresh from D1 on this request. Null for guests. */
  user: UserRow | null;
}

export type AppEnv = { Bindings: Env; Variables: AppVars };
