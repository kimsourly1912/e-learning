import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { logError, logInfo, safeErrorMessage } from "#server/utils/log";
import {
  claimJobStatement,
  ensureJobRowStatement,
  jobFailedStatement,
  jobSucceededStatement,
} from "./jobs.repository";

/** A job may run this long before another run can take its lock. Workers cron runs stop at 15 minutes. */
const DEFAULT_LEASE_MS = 15 * 60 * 1000;

export interface RunJobOptions {
  db: Db;
  /** The Nitro task name, for example "outbox:deliver". One job_runs row per name. */
  name: string;
  /**
   * What one run is for, for example the week start for the Monday job. A key that already succeeded
   * is skipped, so a repeated cron fire changes nothing. Leave it out for jobs that should run every
   * time (they are still never run twice at once).
   */
  runKey?: string;
  now: number;
  leaseMs?: number;
  run: () => Promise<void>;
}

export type RunJobResult = { status: "ran" } | { status: "skipped" };

/**
 * Runs a scheduled job at most once at a time, and at most once per run key, recording the result
 * in job_runs. If the Worker dies mid-run, the lease expires and the next fire runs it again,
 * so every job must still be safe to repeat.
 */
export async function runJob(options: RunJobOptions): Promise<RunJobResult> {
  const { db, name, runKey, now, leaseMs = DEFAULT_LEASE_MS, run } = options;
  const claimedLockUntil = now + leaseMs;

  try {
    await runBatch({
      db,
      steps: [
        { statement: ensureJobRowStatement({ db, name }) },
        { statement: claimJobStatement({ db, name, runKey, now, lockUntil: claimedLockUntil }), expectRows: 1 },
      ],
    });
  } catch (error) {
    if (isBatchGuardError(error)) {
      logInfo({ message: "job skipped", fields: { job: name, runKey } });
      return { status: "skipped" };
    }
    throw error;
  }

  try {
    await run();
  } catch (error) {
    const message = safeErrorMessage(error);
    await runBatch({
      db,
      steps: [{ statement: jobFailedStatement({ db, name, now: Date.now(), claimedLockUntil, error: message }) }],
    });
    logError({ message: "job failed", error, fields: { job: name, runKey } });
    throw error;
  }

  await runBatch({
    db,
    steps: [{ statement: jobSucceededStatement({ db, name, now: Date.now(), claimedLockUntil, runKey }) }],
  });
  return { status: "ran" };
}
