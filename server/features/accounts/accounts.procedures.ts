import { os } from "#server/orpc/base";
import { deliverOutboxAfterCommit } from "#server/orpc/outbox";
import { deleteAccount } from "./accounts.service";

// Account deletion (plan M13). The policy is the one of the same name in server/auth/policies.ts, applied before input
// is validated. The account is the session's, never one named by the client.

export const accountProcedures = {
  delete: os.account.delete.handler(async ({ context }) =>
    deleteAccount({
      db: context.db,
      actor: context.actor,
      requestId: context.requestId,
      now: Date.now(),
      afterCommit: (ids) => deliverOutboxAfterCommit({ context, ids }),
    })),
};
