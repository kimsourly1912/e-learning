import { sql } from "drizzle-orm";
import type { Db, Statement } from "#server/utils/db";

// Writes for one use case run in one db.batch: all of it happens or none of it does.
// A guard checks the row count of the statement before it, inside the same batch (decision 0012):
// `INSERT INTO batch_guard ... changes()` fires a trigger that aborts the batch when the count is wrong.
// D1 commits before JavaScript could look at row counts, so a check after the batch would be too late.

const GUARD_FAILED = "BATCH_GUARD_FAILED";

export interface BatchStep {
  statement: Statement;
  /** If set, the batch rolls back unless this statement changed exactly this many rows. */
  expectRows?: number;
}

export interface RunBatchOptions {
  db: Db;
  steps: BatchStep[];
}

export type BatchGuardError = Error & { readonly isBatchGuardError: true };

function batchGuardError(cause: unknown): BatchGuardError {
  const error = new Error(GUARD_FAILED, { cause });
  return Object.assign(error, { isBatchGuardError: true as const });
}

/**
 * True when a batch was rolled back by a guard. The service decides what that means (usually 409
 * VERSION_CONFLICT or INVALID_STATE); it re-reads if it needs to tell "missing" from "stale".
 */
export function isBatchGuardError(value: unknown): value is BatchGuardError {
  return value instanceof Error && (value as Partial<BatchGuardError>).isBatchGuardError === true;
}

interface GuardStatementOptions {
  db: Db;
  expectRows: number;
}

/**
 * The guard written with no bound parameters, the count inlined as a checked integer literal.
 * drizzle-orm 0.45's D1 batch crashes on a raw statement that has parameters (it calls `.bind` on a
 * statement it never prepared), so a parameter here would break every guarded batch on D1.
 */
export function guardStatement(options: GuardStatementOptions) {
  const { db, expectRows } = options;
  if (!Number.isSafeInteger(expectRows) || expectRows < 0) {
    throw new Error(`expectRows must be a whole number >= 0, got ${expectRows}`);
  }
  return db.run(sql.raw(`INSERT INTO batch_guard (name, expected, actual) VALUES ('guard', ${expectRows}, changes())`));
}

/** D1 and libsql word the error differently and drizzle may wrap it; look through the cause chain. */
function isGuardFailure(error: unknown) {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current instanceof Error; depth += 1) {
    if (current.message.includes(GUARD_FAILED)) return true;
    current = current.cause;
  }
  return false;
}

/** Runs the steps as one atomic batch. Throws a BatchGuardError if a guard fails. */
export async function runBatch(options: RunBatchOptions) {
  const { db, steps } = options;
  const statements: Statement[] = [];
  for (const step of steps) {
    statements.push(step.statement);
    if (step.expectRows !== undefined) statements.push(guardStatement({ db, expectRows: step.expectRows }));
  }
  const [first, ...rest] = statements;
  if (!first) return;

  try {
    await db.batch([first, ...rest]);
  } catch (error) {
    if (isGuardFailure(error)) throw batchGuardError(error);
    throw error;
  }
}
