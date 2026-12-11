import { and, eq, isNull, lte, ne, or } from "drizzle-orm";
import { jobRuns } from "#server/db/schema/jobs";
import type { Db } from "#server/utils/db";

// Reads run; writes return statements for runBatch.

export interface JobNameOptions {
  db: Db;
  name: string;
}

export function getJobRun(options: JobNameOptions) {
  const { db, name } = options;
  return db.select().from(jobRuns).where(eq(jobRuns.name, name)).get();
}

/** Makes the job's row on its first run; does nothing after that. */
export function ensureJobRowStatement(options: JobNameOptions) {
  const { db, name } = options;
  return db.insert(jobRuns).values({ name }).onConflictDoNothing();
}

export interface ClaimJobOptions {
  db: Db;
  name: string;
  runKey: string | undefined;
  now: number;
  lockUntil: number;
}

/**
 * Takes the lock if it is free (or expired) and this run key has not already succeeded.
 * Changes one row when claimed, zero otherwise; runBatch's guard turns zero into a skip.
 */
export function claimJobStatement(options: ClaimJobOptions) {
  const { db, name, runKey, now, lockUntil } = options;
  const lockFree = or(isNull(jobRuns.lockUntil), lte(jobRuns.lockUntil, now));
  const keyNotDone =
    runKey === undefined ? undefined : or(isNull(jobRuns.lastSuccessKey), ne(jobRuns.lastSuccessKey, runKey));
  return db
    .update(jobRuns)
    .set({ lockUntil, lastStartedAt: now })
    .where(and(eq(jobRuns.name, name), lockFree, keyNotDone));
}

export interface FinishJobOptions {
  db: Db;
  name: string;
  now: number;
}

export function jobSucceededStatement(options: FinishJobOptions & { runKey: string | undefined }) {
  const { db, name, now, runKey } = options;
  return db
    .update(jobRuns)
    .set({ lockUntil: null, lastSuccessAt: now, lastSuccessKey: runKey ?? null })
    .where(eq(jobRuns.name, name));
}

export function jobFailedStatement(options: FinishJobOptions & { error: string }) {
  const { db, name, now, error } = options;
  return db
    .update(jobRuns)
    .set({ lockUntil: null, lastFailureAt: now, lastError: error.slice(0, 500) })
    .where(eq(jobRuns.name, name));
}
