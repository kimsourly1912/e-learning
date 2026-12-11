import { sql } from "drizzle-orm";
import { check, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

// One row per scheduled job: its lock and its last run, success and failure.
// runJob (server/features/jobs) claims the lock with one guarded update, so two runs never overlap.
export const jobRuns = sqliteTable(
  "job_runs",
  {
    name: text("name").primaryKey(),
    lockUntil: integer("lock_until"),
    lastStartedAt: integer("last_started_at"),
    lastSuccessAt: integer("last_success_at"),
    // The run key of the last successful run (for example a week start). The same key never runs twice.
    lastSuccessKey: text("last_success_key"),
    lastFailureAt: integer("last_failure_at"),
    // Error message only, cut to 500 characters. Never names, emails or links.
    lastError: text("last_error"),
  },
  (table) => [check("job_runs_last_error_length", sql`length(${table.lastError}) <= 500`)],
);
