import { and, eq, sql } from "drizzle-orm";
import { ulid } from "ulidx";
import { checkFact, type FactSetBy } from "@vivaha/shared";
import type { Db } from "../db/client";
import { memoryFactChanges, memoryFacts } from "../db/schema";

export interface FactWrite {
  scope: string;
  key: string;
  value: unknown;
  sourceMsgId?: string | null;
  /**
   * Optimistic lock for read-modify-write (adding to a list).
   * undefined = no check; null = the fact must not exist yet; n = it must still be at version n.
   */
  expectVersion?: number | null;
}

export interface FactActor {
  type: FactSetBy;
  id: string | null;
}

/**
 * Queries that set facts, for a db.batch(). Each fact is checked against the
 * whitelist first; an invalid one throws (callers that take model output must
 * filter with checkFact before calling this).
 *
 * The upsert bumps `version` and records a change row. When the actor is the
 * AI, a fact that an admin set or blocked is left alone (the WHERE on the
 * conflict update), so the AI can never overwrite an admin correction.
 *
 * Layout of the returned list: [change, upsert, change, upsert, ...]. Each
 * upsert returns its row id only if it actually wrote, so the caller can tell
 * a lost optimistic-lock race (empty result) from a write.
 */
export function factWriteQueries(db: Db, weddingId: string, writes: FactWrite[], actor: FactActor) {
  const queries = [];
  for (const w of writes) {
    const checked = checkFact(w.scope, w.key, w.value);
    if (!checked.ok) throw new Error(`invalid fact: ${checked.reason}`);
    const valueJson = JSON.stringify(checked.value);

    const aiGuard =
      actor.type === "ai"
        ? sql`${memoryFacts.setBy} <> 'admin' AND ${memoryFacts.status} <> 'blocked'`
        : sql`1 = 1`;
    const versionGuard =
      w.expectVersion === undefined
        ? sql`1 = 1`
        : w.expectVersion === null
          ? sql`0 = 1`
          : sql`${memoryFacts.version} = ${w.expectVersion}`;

    // Change row first, reading the old value, so it records what was there before.
    queries.push(
      db.insert(memoryFactChanges).select((qb) =>
        qb
          .select({
            id: sql<string>`${ulid()}`.as("id"),
            factId: memoryFacts.id,
            weddingId: memoryFacts.weddingId,
            oldValueJson: memoryFacts.valueJson,
            newValueJson: sql<string>`${valueJson}`.as("new_value_json"),
            oldStatus: memoryFacts.status,
            newStatus: sql<string | null>`NULL`.as("new_status"),
            actorType: sql<FactSetBy>`${actor.type}`.as("actor_type"),
            actorId: sql<string | null>`${actor.id}`.as("actor_id"),
            sourceMsgId: sql<string | null>`${w.sourceMsgId ?? null}`.as("source_msg_id"),
            reason: sql<string | null>`NULL`.as("reason"),
            createdAt: sql<Date>`(cast(unixepoch('subsec') * 1000 as integer))`.as("created_at"),
          })
          .from(memoryFacts)
          .where(
            and(
              eq(memoryFacts.weddingId, weddingId),
              eq(memoryFacts.scope, w.scope),
              eq(memoryFacts.key, w.key),
              sql`${memoryFacts.valueJson} <> ${valueJson}`,
              aiGuard,
              versionGuard,
            ),
          ),
      ),
    );
    queries.push(
      db
        .insert(memoryFacts)
        .values({
          weddingId,
          scope: w.scope,
          key: w.key,
          valueJson,
          sourceMsgId: w.sourceMsgId ?? null,
          setBy: actor.type,
        })
        .onConflictDoUpdate({
          target: [memoryFacts.weddingId, memoryFacts.scope, memoryFacts.key],
          set: {
            valueJson,
            sourceMsgId: w.sourceMsgId ?? null,
            setBy: actor.type,
            // A user or admin re-stating a fact clears a "this is wrong" flag; the AI never unblocks.
            status: actor.type === "ai" ? sql`${memoryFacts.status}` : "active",
            version: sql`${memoryFacts.version} + 1`,
            updatedAt: new Date(),
          },
          setWhere: sql`${memoryFacts.valueJson} <> ${valueJson} AND (${aiGuard}) AND (${versionGuard})`,
        })
        .returning({ id: memoryFacts.id }),
    );
  }
  return queries;
}

/** Current facts with versions, for read-modify-write by the extractor. */
export async function readFactsWithVersion(db: Db, weddingId: string, scopes: string[]) {
  const rows = await db
    .select()
    .from(memoryFacts)
    .where(and(eq(memoryFacts.weddingId, weddingId), sql`${memoryFacts.scope} IN ${scopes}`));
  return rows;
}

/** Facts the AI should see: active ones for the wedding scope plus one service scope ("*" = every service). */
export async function readFacts(db: Db, weddingId: string, serviceSlug?: string) {
  const rows = await db
    .select({ scope: memoryFacts.scope, key: memoryFacts.key, valueJson: memoryFacts.valueJson })
    .from(memoryFacts)
    .where(
      and(
        eq(memoryFacts.weddingId, weddingId),
        eq(memoryFacts.status, "active"),
        serviceSlug === "*"
          ? undefined
          : serviceSlug
            ? sql`${memoryFacts.scope} IN ('wedding', ${serviceSlug})`
            : eq(memoryFacts.scope, "wedding"),
      ),
    );
  return rows.map((r) => ({ scope: r.scope, key: r.key, value: JSON.parse(r.valueJson) as unknown }));
}

