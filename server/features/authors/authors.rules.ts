import type { ApplicationState } from "#shared/authors";
import type { authorApplications } from "#server/db/schema/authors";

// Pure author rules, tested without a database (M27, decision 0067).

export type ApplicationRow = typeof authorApplications.$inferSelect;

/** After a rejection a learner waits 30 days, counted from the decision. After a withdrawal there is no wait. */
export const REAPPLY_WAIT_MS = 30 * 24 * 60 * 60 * 1000;

export interface ReapplyOptions {
  /** The caller's newest rejection, or null. */
  rejectedAt: number | null;
  now: number;
}

/** When the caller may apply again, or null when there is no wait now. */
export function reapplyAt(options: ReapplyOptions) {
  const { rejectedAt, now } = options;
  if (rejectedAt === null) return null;
  const at = rejectedAt + REAPPLY_WAIT_MS;
  return now >= at ? null : at;
}

/** What the header shows for the caller's newest request. A withdrawn or approved one counts as none. */
export function applicationState(status: ApplicationRow["status"] | null): ApplicationState {
  return status === "pending" || status === "rejected" ? status : "none";
}
