import { deliverOutbox } from "#server/features/outbox";
import { logError } from "#server/utils/log";
import type { RpcContext } from "./context";

export interface DeliverAfterCommitOptions {
  context: RpcContext;
  /** The outbox ids the request's batch just committed. */
  ids: string[];
}

/**
 * Sends the messages a request just committed, after the response, without making the user wait.
 * If this fails or the Worker stops, the outbox:deliver task retries them.
 * Call it only after runBatch has returned.
 */
export function deliverOutboxAfterCommit(options: DeliverAfterCommitOptions) {
  const { context, ids } = options;
  if (ids.length === 0) return;
  const delivery = deliverOutbox({ db: context.db, senders: context.outboxSenders, now: Date.now(), ids }).catch((error: unknown) => {
    logError({ message: "after-commit outbox delivery failed", error, fields: { requestId: context.requestId } });
  });
  context.waitUntil(delivery);
}
