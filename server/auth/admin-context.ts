import type { Db } from "#server/utils/db";

/** What every admin action's service gets: who acts and when. The caller has passed the policy. */
export interface AdminContext {
  db: Db;
  /** The admin, from the session. */
  actorId: string;
  requestId: string | null;
  now: number;
}
