import type { Actor } from "#server/auth/actor";
import { requireUserId } from "#server/auth/actor";
import { deleteUserStatement, deleteUserVerificationsStatement, findUserEmail, isAdminUser } from "#server/auth/account-rows";
import { auditEventStatement, forgetUserInAuditStatement } from "#server/features/audit";
import { certificatePdfKeysOfUser } from "#server/features/certificates";
import { accountCourseDeletion } from "#server/features/courses";
import { outboxEmailsToStatement, outboxMessageStatement } from "#server/features/outbox";
import type { BatchStep } from "#server/utils/batch";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { isForeignKeyViolation } from "#server/utils/db-errors";
import { sharedError } from "#server/utils/errors";
import { newId } from "#server/utils/ids";
import { adminAccountError, authorHasCoursesError, reauthRequiredError } from "./accounts.errors";
import { isRecentSignIn } from "./accounts.rules";

// Account deletion (plan M13; spec "Deleting an account"). The learner deletes their own account from settings; the user
// row goes and every learner table follows through `on delete cascade` (profile, progress, quiz attempts, exam tries,
// certificates, points, weekly and all-time totals, badges, the missed-verification-points record, reports about them,
// author applications and author profile). An author's drafts are deleted with it (M27).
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
 * an `account.delete` audit row that names no user, and the user row itself (guarded: exactly one row, never an
 * admin's). An author's drafts and their files go first, in the same batch. The sessions end with the user row, so the
 * next request is a visitor's. Refused: an admin (403 ADMIN_ACCOUNT), the owner of a course that has left draft (403
 * AUTHOR_HAS_COURSES; whatever their author status is now), and a session that signed in more than 24 hours ago (403
 * REAUTH_REQUIRED).
 */
export async function deleteAccount(options: DeleteAccountOptions) {
  const { db, actor, requestId, now, afterCommit } = options;
  const userId = requireUserId(actor);
  if (actor.kind === "user" && actor.isAdmin) throw adminAccountError();
  if (actor.kind !== "user" || !isRecentSignIn({ signedInAt: actor.signedInAt, now })) throw reauthRequiredError();

  const [email, pdfKeys, courses] = await Promise.all([
    findUserEmail({ db, userId }),
    certificatePdfKeysOfUser({ db, userId }),
    accountCourseDeletion({ db, actorId: userId, requestId, now }),
  ]);
  // Gone already: a second click raced the first one, which deleted the account.
  if (email === null) return { deleted: true as const };
  if (courses.blocked) throw authorHasCoursesError();

  const pdfDeletes = pdfKeys.map((key) => outboxMessageStatement({ db, message: { kind: "r2_delete", payload: { key } }, now }));
  const steps: BatchStep[] = [
    // Before the audit rows forget the user, so these deletes' own rows do too.
    ...courses.steps,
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
    if (!isBatchGuardError(error) && !isForeignKeyViolation(error)) throw error;
    // Something changed since the reads: deleted by a racing click (done), made an admin, or a course was published,
    // made or edited in another tab (the owner_id key and the draft's version guard stop the batch).
    if ((await findUserEmail({ db, userId })) === null) return { deleted: true as const };
    if (await isAdminUser({ db, userId })) throw adminAccountError();
    if ((await accountCourseDeletion({ db, actorId: userId, requestId, now })).blocked) throw authorHasCoursesError();
    throw sharedError({ code: "INVALID_STATE" });
  }
  afterCommit([...courses.ids, ...pdfDeletes.map((message) => message.id)]);
  return { deleted: true as const };
}
