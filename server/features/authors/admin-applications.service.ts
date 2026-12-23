import { ADMIN_APPLICATIONS_PER_PAGE } from "#shared/contracts/admin";
import type {
  AdminApplicationListView,
  AdminApplicationView,
  AdminApproveInput,
  AdminAuthorLookupInput,
  AdminAuthorLookupView,
  AdminGrantAuthorInput,
  AdminRejectInput,
} from "#shared/contracts/admin";
import { activateAuthorStatement, findAccountByEmail, findAccountById } from "#server/auth/account-rows";
import type { AdminContext } from "#server/auth/admin-context";
import { auditEventStatement } from "#server/features/audit";
import { outboxMessageStatement } from "#server/features/outbox";
import type { EmailPayload } from "#server/features/outbox";
import { getBoardProfiles } from "#server/features/profiles";
import { countFinishedCourses } from "#server/features/progress";
import type { BatchStep } from "#server/utils/batch";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { applicationApprovedMessage, applicationRejectedMessage } from "./authors.emails";
import {
  alreadyAuthorError,
  applicationDecidedError,
  applicationNotFoundError,
  authorRevokedError,
  publicNameTakenError,
  staleVersionError,
  userNotFoundError,
  userNotVerifiedError,
} from "./authors.errors";
import { toAdminApplicationItem, toAdminApplicationView } from "./authors.mappers";
import {
  approvePendingOfUserStatement,
  countApplications,
  decideApplicationStatement,
  findApplication,
  findNewestApplication,
  listApplications,
  upsertAuthorProfileStatement,
} from "./authors.repository";
import { newAuthorRefusal } from "./authors.rules";
import { isPublicNameTaken, requirePublicName } from "./public-names.service";

// The admin's side of author applications (M27, decision 0067). Each caller has passed the `admin` policy. Kept out of the
// feature's index: it asks the progress feature, which stands on courses, which asks this feature for public names.

export async function listApplicationsForAdmin(options: { db: Db; page: number }): Promise<AdminApplicationListView> {
  const { db, page } = options;
  const limit = ADMIN_APPLICATIONS_PER_PAGE;
  const [rows, counts] = await Promise.all([listApplications({ db, limit, offset: (page - 1) * limit }), countApplications(db)]);
  return {
    applications: rows.map(toAdminApplicationItem),
    page,
    pageCount: Math.max(1, Math.ceil(counts.total / limit)),
    pendingCount: counts.pending,
  };
}

export async function getApplicationForAdmin(options: { db: Db; id: string }): Promise<AdminApplicationView> {
  const { db, id } = options;
  const row = await findApplication({ db, id });
  if (!row) throw applicationNotFoundError();
  const { userId } = row;
  const [account, coursesFinished] = await Promise.all([findAccountById({ db, userId }), countFinishedCourses({ db, userId })]);
  // The request goes with the account, so a missing one was deleted between the two reads.
  if (!account) throw applicationNotFoundError();
  return toAdminApplicationView({ row, account, coursesFinished });
}

/** The waiting request at the version the admin saw, or the refusal that says why not. */
async function requireWaiting(options: { db: Db; input: Pick<AdminApproveInput, "id" | "expectedVersion"> }) {
  const { db, input } = options;
  const row = await findApplication({ db, id: input.id });
  if (!row) throw applicationNotFoundError();
  if (row.status !== "pending") throw applicationDecidedError();
  if (row.version !== input.expectedVersion) throw staleVersionError(row.version);
  return row;
}

interface DecideOptions extends AdminContext {
  input: AdminApproveInput;
  status: "approved" | "rejected";
  reason: string | null;
}

/** One decision in one batch: the request (guarded), for an approval the author and the profile, the audit row, the email. */
async function decide(options: DecideOptions): Promise<AdminApplicationView> {
  const { db, actorId, requestId, siteOrigin, afterCommit, now, input, status, reason } = options;
  const { id, expectedVersion } = input;
  const row = await requireWaiting(options);
  const { userId } = row;
  const account = await findAccountById({ db, userId });
  if (!account) throw applicationNotFoundError();
  if (status === "approved" && account.authorStatus !== "none") throw alreadyAuthorError();

  // The admin may type another name than the request's: it can be taken by now.
  const name = status === "approved" ? await requirePublicName({ db, userId, publicName: input.publicName ?? row.publicName }) : null;

  const to = account.email;
  const payload: EmailPayload = reason === null ? applicationApprovedMessage({ to, siteOrigin }) : applicationRejectedMessage({ to, siteOrigin, reason });
  const email = outboxMessageStatement({ db, message: { kind: "email", payload }, now });
  const authorSteps: BatchStep[] = name ? newAuthorSteps({ db, userId, ...name, now }) : [];
  try {
    await runBatch({
      db,
      steps: [
        { statement: decideApplicationStatement({ db, id, expectedVersion, status, decidedBy: actorId, reason, now }), expectRows: 1 },
        ...authorSteps,
        {
          // Never the reason: audit rows outlive the account and hold no typed text.
          statement: auditEventStatement({
            db,
            actorId,
            action: status === "approved" ? "admin.application.approve" : "admin.application.reject",
            targetType: "author_application",
            targetId: id,
            metadata: { applicantId: userId },
            requestId,
            now,
          }),
        },
        { statement: email.statement },
      ],
    });
  } catch (error) {
    if (isPublicNameTaken(error)) throw publicNameTakenError();
    if (!isBatchGuardError(error)) throw error;
    // Another decision, a withdrawal, a deleted account, or a grant by email came first.
    await requireWaiting(options);
    throw alreadyAuthorError();
  }
  afterCommit([email.id]);
  return getApplicationForAdmin({ db, id });
}

interface NewAuthorOptions {
  db: Db;
  userId: string;
  publicName: string;
  publicNameKey: string;
  now: number;
}

/** Guarded: only a verified account that was never an author. */
function newAuthorSteps(options: NewAuthorOptions): BatchStep[] {
  return [
    { statement: activateAuthorStatement(options), expectRows: 1 },
    { statement: upsertAuthorProfileStatement(options) },
  ];
}

export async function approveApplication(options: AdminContext & { input: AdminApproveInput }) {
  return decide({ ...options, status: "approved", reason: null });
}

export async function rejectApplication(options: AdminContext & { input: AdminRejectInput }) {
  return decide({ ...options, status: "rejected", reason: options.input.reason });
}

/** The refusal of an account that can't become an author, whoever asks. */
const NEW_AUTHOR_ERRORS = { AUTHOR_REVOKED: authorRevokedError, ALREADY_AUTHOR: alreadyAuthorError, USER_NOT_VERIFIED: userNotVerifiedError };

/** Who has this email, for the dialog that confirms the person before a grant. Changes nothing. */
export async function lookupAuthor(options: { db: Db; input: AdminAuthorLookupInput }): Promise<AdminAuthorLookupView> {
  const { db, input } = options;
  const account = await findAccountByEmail({ db, email: input.email });
  if (!account) throw userNotFoundError();
  const profiles = await getBoardProfiles({ db, userIds: [account.id] });
  return {
    userId: account.id,
    nickname: profiles.get(account.id)?.nickname ?? null,
    emailVerified: account.emailVerified,
    authorStatus: account.authorStatus,
    suspended: account.suspendedAt !== null,
    refusal: newAuthorRefusal(account),
  };
}

/** Makes an account an author by its email, without a request. A waiting request is approved in the same batch. */
export async function grantAuthor(options: AdminContext & { input: AdminGrantAuthorInput }) {
  const { db, actorId, requestId, siteOrigin, afterCommit, now, input } = options;
  const { publicName } = input;

  async function requireNewAuthor() {
    const account = await findAccountByEmail({ db, email: input.email });
    if (!account) throw userNotFoundError();
    const refusal = newAuthorRefusal(account);
    if (refusal) throw NEW_AUTHOR_ERRORS[refusal]();
    return account;
  }

  const { id: userId, email: to } = await requireNewAuthor();
  const name = await requirePublicName({ db, userId, publicName });
  const waiting = await findNewestApplication({ db, userId });
  const closedApplication = waiting?.status === "pending";
  const email = outboxMessageStatement({ db, message: { kind: "email", payload: applicationApprovedMessage({ to, siteOrigin }) }, now });
  try {
    await runBatch({
      db,
      steps: [
        ...newAuthorSteps({ db, userId, ...name, now }),
        // Zero or one row on purpose: a request sent or withdrawn since the read changes nothing for the admin.
        { statement: approvePendingOfUserStatement({ db, userId, decidedBy: actorId, now }) },
        {
          statement: auditEventStatement({
            db, actorId, action: "admin.author.grant", targetType: "user", targetId: userId, metadata: { closedApplication }, requestId, now,
          }),
        },
        { statement: email.statement },
      ],
    });
  } catch (error) {
    if (isPublicNameTaken(error)) throw publicNameTakenError();
    if (isBatchGuardError(error)) await requireNewAuthor();
    throw error;
  }
  afterCommit([email.id]);
  return { publicName, closedApplication };
}
