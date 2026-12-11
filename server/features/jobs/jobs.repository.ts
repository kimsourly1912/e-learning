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
  /** The lock_until this run claimed. The write changes nothing if another run holds the job now. */
  claimedLockUntil: number;
}

/**
 * Records a success, only while this run still holds the job: if its lease ran out and another run took
 * over, this changes nothing, so it can't clear the other run's lock or mark its key done for it.
 */
export function jobSucceededStatement(options: FinishJobOptions & { runKey: string | undefined }) {
  const { db, name, now, claimedLockUntil, runKey } = options;
  return db
    .update(jobRuns)
    .set({ lockUntil: null, lastSuccessAt: now, lastSuccessKey: runKey ?? null })
    .where(and(eq(jobRuns.name, name), eq(jobRuns.lockUntil, claimedLockUntil)));
}

/** Records a failure, fenced by the claimed lock like jobSucceededStatement. */
export function jobFailedStatement(options: FinishJobOptions & { error: string }) {
  const { db, name, now, claimedLockUntil, error } = options;
  return db
    .update(jobRuns)
    .set({ lockUntil: null, lastFailureAt: now, lastError: error.slice(0, 500) })
    .where(and(eq(jobRuns.name, name), eq(jobRuns.lockUntil, claimedLockUntil)));
}
