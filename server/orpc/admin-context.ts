import { requireUserId } from "#server/auth/actor";
import type { AdminContext } from "#server/auth/admin-context";
import type { RpcContext } from "./context";
import { deliverOutboxAfterCommit } from "./outbox";

/** The AdminContext of one call. */
export function adminContext(context: RpcContext): AdminContext {
  return {
    db: context.db,
    actorId: requireUserId(context.actor),
    requestId: context.requestId,
    siteOrigin: context.siteOrigin,
    afterCommit: (ids) => deliverOutboxAfterCommit({ context, ids }),
    now: Date.now(),
  };
}
