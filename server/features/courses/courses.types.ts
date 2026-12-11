import type { Db } from "#server/utils/db";

/** What every author write needs, from the procedure: who acts, the request id for the audit row, and the clock. */
export interface AuthorContext {
  db: Db;
  /** The author's user id, from the session. */
  actorId: string;
  requestId: string;
  now: number;
  /** Sends outbox messages (R2 deletes) the batch just committed, after the response. */
  afterCommit: (outboxIds: string[]) => void;
}
