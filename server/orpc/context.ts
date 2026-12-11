import type { Actor } from "#server/auth/actor";
import type { OutboxSenders } from "#server/features/outbox";
import type { Db } from "#server/utils/db";
import type { FileStore } from "#server/utils/file-store";

/** What every procedure gets. Built per request by server/routes/rpc/[...].ts. */
export interface RpcContext {
  requestId: string;
  /** From the session only, never from the client. */
  actor: Actor;
  db: Db;
  outboxSenders: OutboxSenders;
  /** Uploaded files (R2). */
  files: FileStore;
  /** Keeps the Worker alive for work after the response (outbox delivery). */
  waitUntil: (promise: Promise<unknown>) => void;
}
