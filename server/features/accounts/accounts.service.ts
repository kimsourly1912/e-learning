import type { Actor } from "#server/auth/actor";
import { requireUserId } from "#server/auth/actor";
import { deleteUserStatement, deleteUserVerificationsStatement, findUserEmail } from "#server/auth/account-rows";
import { auditEventStatement, forgetUserInAuditStatement } from "#server/features/audit";
import { certificatePdfKeysOfUser } from "#server/features/certificates";
import { outboxEmailsToStatement, outboxMessageStatement } from "#server/features/outbox";
import type { BatchStep } from "#server/utils/batch";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { newId } from "#server/utils/ids";
import { authorAccountError, reauthRequiredError } from "./accounts.errors";
import { isRecentSignIn } from "./accounts.rules";

// Account deletion (plan M13; spec "Deleting an account"). The learner deletes their own account from settings; the user
// row goes and every learner table follows through `on delete cascade` (profile, progress, quiz attempts, exam tries,
// certificates, points, weekly and all-time totals, badges, the missed-verification-points record, reports about them).
// A report they filed stays with no reporter. Afterwards no table holds their id (owner's decision, M13).

export interface DeleteAccountOptions {
  db: Db;
  /** From the session, never the client. */
  actor: Actor;
  requestId: string | null;
  now: number;
  /** Delivers the batch's outbox messages after the commit (the cached PDF deletes). */
  afterCommit: (ids: string[]) => void;
}

/**
 * Deletes the caller's account in one batch: the R2 deletes of their cached certificate PDFs (outbox), every outbox
 * email to their address (sent or not), their id taken out of older audit rows, their pending password reset tokens,
 * an `account.delete` audit row that names no user, and the user row itself (guarded: exactly one row, never the
 * author's). The sessions end with the user row, so the next request is a visitor's. The author is refused (403 AUTHOR_ACCOUNT), and so is a session that
 * signed in more than 24 hours ago (403 REAUTH_REQUIRED).
 */
export async function deleteAccount(options: DeleteAccountOptions) {
  const { db, actor, requestId, now, afterCommit } = options;
  const userId = requireUserId(actor);
  if (actor.kind === "user" && actor.isAuthor) throw authorAccountError();
  if (actor.kind !== "user" || !isRecentSignIn(actor.signedInAt, now)) throw reauthRequiredError();

  const [email, pdfKeys] = await Promise.all([findUserEmail({ db, userId }), certificatePdfKeysOfUser({ db, userId })]);
  // Gone already: a second click raced the first one, which deleted the account.
  if (email === null) return { deleted: true as const };

  const pdfDeletes = pdfKeys.map((key) => outboxMessageStatement({ db, message: { kind: "r2_delete", payload: { key } }, now }));
  const steps: BatchStep[] = [
    ...pdfDeletes.map((message) => ({ statement: message.statement })),
    { statement: outboxEmailsToStatement({ db, email }) },
    { statement: forgetUserInAuditStatement({ db, userId }) },
    { statement: deleteUserVerificationsStatement({ db, userId }) },
    {
      statement: auditEventStatement({
        db,
        actorId: null,
        action: "account.delete",
        targetType: "account",
        targetId: newId(),
        metadata: { certificates: pdfKeys.length },
        requestId,
        now,
      }),
    },
    { statement: deleteUserStatement({ db, userId }), expectRows: 1 },
  ];

  try {
    await runBatch({ db, steps });
  } catch (error) {
    if (!isBatchGuardError(error)) throw error;
    // The user row changed zero rows: deleted by a racing click (done), or made the author meanwhile (refused).
    if ((await findUserEmail({ db, userId })) === null) return { deleted: true as const };
    throw authorAccountError();
  }
  afterCommit(pdfDeletes.map((message) => message.id));
  return { deleted: true as const };
}
