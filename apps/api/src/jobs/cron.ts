import { and, desc, eq, gt, isNotNull, lt, sql } from "drizzle-orm";
import { getDb, type Db } from "../db/client";
import { adminAlerts, auditLog, jobRuns, users, weddings } from "../db/schema";
import type { Env } from "../env";
import { retryPendingExtractions } from "../memory/extract";
import { summariseActiveChats } from "../memory/summary";
import { sendPendingPushes } from "../notify/push";
import { pruneRateCounters } from "../lib/ratelimit";
import { DELETE_GRACE_DAYS } from "../routes/me";

export const CRON = {
  /** Every 5 minutes: memory retries and push notifications. */
  frequent: "*/5 * * * *",
  /** 02:00 India time: summaries backstop and the job health check. */
  nightly: "30 20 * * *",
} as const;

/** Run one job, record it in job_runs, and alert the admin if it throws. */
export async function runJob<T>(db: Db, job: string, fn: () => Promise<T>): Promise<T | undefined> {
  const [run] = await db.insert(jobRuns).values({ job, startedAt: new Date() }).returning({ id: jobRuns.id });
  try {
    const result = await fn();
    await db
      .update(jobRuns)
      .set({ status: "ok", finishedAt: new Date(), detail: JSON.stringify(result ?? null).slice(0, 500) })
      .where(eq(jobRuns.id, run!.id));
    return result;
  } catch (e) {
    const msg = `${(e as Error).name}: ${(e as Error).message}`.slice(0, 500);
    await db.batch([
      db.update(jobRuns).set({ status: "failed", finishedAt: new Date(), detail: msg }).where(eq(jobRuns.id, run!.id)),
      db.insert(adminAlerts).values({ type: "job_failure", refId: run!.id, detail: `Job "${job}" failed: ${msg}` }),
    ]);
    console.error(JSON.stringify({ at: "cron", job, error: msg }));
    return undefined;
  }
}

/** A job that has not finished OK within its window raises one alert. */
export async function checkJobHealth(db: Db, now = Date.now()) {
  const expectations: { job: string; withinMs: number }[] = [
    { job: "memory_retry", withinMs: 26 * 3_600_000 },
    // The weekly backup runs in GitHub Actions and reports back.
    { job: "backup", withinMs: 8 * 86_400_000 },
  ];
  const missing: string[] = [];
  for (const e of expectations) {
    const ok = await db.query.jobRuns.findFirst({
      where: and(eq(jobRuns.job, e.job), eq(jobRuns.status, "ok"), gt(jobRuns.startedAt, new Date(now - e.withinMs))),
      orderBy: desc(jobRuns.id),
    });
    if (!ok) missing.push(e.job);
  }
  if (missing.length) {
    const detail = `No successful run recently: ${missing.join(", ")}`;
    // One open alert is enough; do not add a new one every night.
    const open = await db.query.adminAlerts.findFirst({
      where: and(eq(adminAlerts.type, "job_failure"), eq(adminAlerts.status, "open"), eq(adminAlerts.detail, detail)),
    });
    if (!open) await db.insert(adminAlerts).values({ type: "job_failure", detail });
  }
  return { missing };
}

export async function handleCron(cron: string, env: Env) {
  const db = getDb(env.DB);
  if (cron === CRON.frequent) {
    await runJob(db, "memory_retry", () => retryPendingExtractions(env, db));
    await runJob(db, "push", () => sendPendingPushes(env, db));
  } else if (cron === CRON.nightly) {
    await runJob(db, "summaries", () => summariseActiveChats(env, db));
    await runJob(db, "delete_requested", () => deleteRequestedAccounts(db));
    await runJob(db, "job_health", () => checkJobHealth(db));
    await runJob(db, "rate_prune", () => pruneRateCounters(db));
  }
}

/** Accounts whose delete-my-data request is older than the grace period are removed for good. */
export async function deleteRequestedAccounts(db: Db, now = Date.now()) {
  const due = await db
    .select({ id: users.id })
    .from(users)
    .where(and(isNotNull(users.deleteRequestedAt), lt(users.deleteRequestedAt, new Date(now - DELETE_GRACE_DAYS * 86_400_000))))
    .limit(50);
  for (const u of due) {
    const w = await db.query.weddings.findFirst({ where: eq(weddings.ownerUserId, u.id), columns: { id: true } });
    const wid = w?.id ?? "-";
    await db.batch([
      // Delete-my-data covers the audit log too: keep who did what (ids), drop the personal text.
      db.update(auditLog).set({ beforeJson: null, afterJson: null }).where(sql`
        entity_id IN (${u.id}, ${wid})
        OR entity_id LIKE ${`${wid}:%`}
        OR entity_id IN (SELECT id FROM memory_facts WHERE wedding_id = ${wid})
        OR entity_id IN (SELECT id FROM ai_notes WHERE wedding_id = ${wid})
        OR entity_id IN (SELECT id FROM leads WHERE wedding_id = ${wid})
        OR entity_id IN (SELECT id FROM meetings WHERE wedding_id = ${wid})
        OR entity_id IN (SELECT q.id FROM quotes q JOIN leads l ON l.id = q.lead_id WHERE l.wedding_id = ${wid})`),
      db.delete(users).where(eq(users.id, u.id)),
      db.insert(auditLog).values({ actorId: "system", action: "user_delete", entity: "user", entityId: u.id }),
    ]);
  }
  return { deleted: due.length };
}
