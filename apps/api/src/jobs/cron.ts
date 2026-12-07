import { and, desc, eq, gt } from "drizzle-orm";
import { getDb, type Db } from "../db/client";
import { adminAlerts, jobRuns } from "../db/schema";
import type { Env } from "../env";
import { retryPendingExtractions } from "../memory/extract";
import { summariseActiveChats } from "../memory/summary";

export const CRON = {
  /** Every 15 minutes: memory retries (and reminders, added later). */
  frequent: "*/15 * * * *",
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
  const expectations: { job: string; withinMs: number }[] = [{ job: "memory_retry", withinMs: 26 * 3_600_000 }];
  const missing: string[] = [];
  for (const e of expectations) {
    const ok = await db.query.jobRuns.findFirst({
      where: and(eq(jobRuns.job, e.job), eq(jobRuns.status, "ok"), gt(jobRuns.startedAt, new Date(now - e.withinMs))),
      orderBy: desc(jobRuns.id),
    });
    if (!ok) missing.push(e.job);
  }
  if (missing.length) {
    await db.insert(adminAlerts).values({ type: "job_failure", detail: `No successful run recently: ${missing.join(", ")}` });
  }
  return { missing };
}

export async function handleCron(cron: string, env: Env) {
  const db = getDb(env.DB);
  if (cron === CRON.frequent) {
    await runJob(db, "memory_retry", () => retryPendingExtractions(env, db));
  } else if (cron === CRON.nightly) {
    await runJob(db, "summaries", () => summariseActiveChats(env, db));
    await runJob(db, "job_health", () => checkJobHealth(db));
  }
}
