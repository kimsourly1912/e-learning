import type { ApplicationSubmitInput, ApplicationWithdrawInput, MyApplicationView } from "#shared/contracts/author";
import { confirmMayBecomeAuthorStatement, findAccountById, findAuthorRevocation } from "#server/auth/account-rows";
import type { Actor } from "#server/auth/actor";
import { requireUserId } from "#server/auth/actor";
import { auditEventStatement } from "#server/features/audit";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { isUniqueViolation } from "#server/utils/db-errors";
import { sharedError } from "#server/utils/errors";
import { newId } from "#server/utils/ids";
import {
  applicationDecidedError,
  applicationNotFoundError,
  applicationPendingError,
  applicationsClosedError,
  applicationWaitError,
  newAuthorError,
  staleVersionError,
  turnstileFailedError,
} from "./authors.errors";
import { toMyApplication } from "./authors.mappers";
import { findApplication, insertApplicationStatement, withdrawApplicationStatement } from "./authors.repository";
import { newAuthorRefusal } from "./authors.rules";
import { getApplicationStanding } from "./authors.service";
import { requirePublicName } from "./public-names.service";

// A learner's own requests to become an author (M27, decision 0067). The admin's side is admin-applications.service.ts.

export interface ApplicantContext {
  db: Db;
  actor: Actor;
  /** AUTHOR_APPLICATIONS_OPEN is "true". */
  applicationsOpen: boolean;
  now: number;
}

export async function getMyApplication(options: ApplicantContext): Promise<MyApplicationView> {
  const { db, actor, applicationsOpen, now } = options;
  const userId = requireUserId(actor);
  const [{ application, state, reapplyAt }, revocation] = await Promise.all([
    getApplicationStanding({ db, userId, now }),
    findAuthorRevocation({ db, userId }),
  ]);
  const mayBecomeAuthor = actor.kind === "user" && actor.emailVerified && actor.canApplyAsAuthor === true;
  return {
    applicationsOpen,
    canApply: applicationsOpen && mayBecomeAuthor && state !== "pending" && reapplyAt === null,
    reapplyAt,
    application: application ? toMyApplication(application) : null,
    revoked: revocation,
  };
}

export interface SubmitApplicationOptions extends ApplicantContext {
  input: ApplicationSubmitInput;
  requestId: string | null;
  /** Asks Cloudflare whether the token is good. Throws when it can't ask. */
  verifyTurnstile: (token: string) => Promise<boolean>;
}

/**
 * Sends a request. The policy already checked a verified email and that the caller was never an author; the
 * account is read here, and the batch checks it again, so a grant or a suspension made meanwhile leaves no waiting request. The token is checked last: it works once, and
 * a refusal the learner can fix shouldn't use it up.
 */
export async function submitApplication(options: SubmitApplicationOptions): Promise<MyApplicationView> {
  const { db, actor, applicationsOpen, input, requestId, verifyTurnstile, now } = options;
  const userId = requireUserId(actor);
  if (!applicationsOpen) throw applicationsClosedError();

  /** The account, only while it may become an author. */
  async function requireNewAuthor() {
    const account = await findAccountById({ db, userId });
    if (!account) throw sharedError({ code: "UNAUTHENTICATED" });
    const refusal = newAuthorRefusal(account);
    if (refusal) throw newAuthorError(refusal);
  }

  await requireNewAuthor();
  const { state, reapplyAt } = await getApplicationStanding({ db, userId, now });
  if (state === "pending") throw applicationPendingError();
  if (reapplyAt !== null) throw applicationWaitError(reapplyAt);
  await requirePublicName({ db, userId, publicName: input.publicName });
  if (!(await verifyTurnstile(input.turnstileToken))) throw turnstileFailedError();

  const id = newId();
  const { publicName, teaches, sampleUrl = null } = input;
  try {
    await runBatch({
      db,
      steps: [
        { statement: confirmMayBecomeAuthorStatement({ db, userId }), expectRows: 1 },
        { statement: insertApplicationStatement({ db, id, userId, publicName, teaches, sampleUrl, now }) },
        {
          statement: auditEventStatement({
            db, actorId: userId, action: "author.application.submit", targetType: "author_application", targetId: id, requestId, now,
          }),
        },
      ],
    });
  } catch (error) {
    if (isUniqueViolation({ error, indexName: "author_applications." })) throw applicationPendingError();
    if (isBatchGuardError(error)) await requireNewAuthor();
    throw error;
  }
  return getMyApplication(options);
}

export interface WithdrawApplicationOptions extends ApplicantContext {
  input: ApplicationWithdrawInput;
}

/** Takes back the caller's own waiting request. It works while applications are switched off too. */
export async function withdrawApplication(options: WithdrawApplicationOptions): Promise<MyApplicationView> {
  const { db, actor, input, now } = options;
  const { id, expectedVersion } = input;
  const userId = requireUserId(actor);

  async function refuseUnlessOpen() {
    const row = await findApplication({ db, id });
    if (!row || row.userId !== userId) throw applicationNotFoundError();
    if (row.status !== "pending") throw applicationDecidedError();
    if (row.version !== expectedVersion) throw staleVersionError(row.version);
  }

  await refuseUnlessOpen();
  try {
    await runBatch({ db, steps: [{ statement: withdrawApplicationStatement({ db, id, expectedVersion, now }), expectRows: 1 }] });
  } catch (error) {
    if (isBatchGuardError(error)) await refuseUnlessOpen();
    throw error;
  }
  return getMyApplication(options);
}
