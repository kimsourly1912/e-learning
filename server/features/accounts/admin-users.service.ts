import { ADMIN_USERS_PER_PAGE } from "#shared/contracts/admin";
import type { AdminUserActionInput, AdminUserListInput, AdminUserListView, AdminUserView } from "#shared/contracts/admin";
import {
  countAdminAccounts,
  deleteUserSessionsStatement,
  findAdminAccount,
  listAdminAccounts,
  restoreAuthorStatement,
  revokeAuthorStatement,
  suspendUserStatement,
  unsuspendUserStatement,
} from "#server/auth/account-rows";
import type { AdminAccount } from "#server/auth/account-rows";
import type { AdminContext } from "#server/auth/admin-context";
import { auditEventStatement } from "#server/features/audit";
import { getPublicNames, listApplicationsOfUser, userIdsWithPublicNameLike } from "#server/features/authors";
import { countCoursesByOwner } from "#server/features/courses";
import { outboxMessageStatement } from "#server/features/outbox";
import type { EmailPayload } from "#server/features/outbox";
import { getBoardProfiles, userIdsWithNicknameLike } from "#server/features/profiles";
import { listOpenReportsAgainst } from "#server/features/reports";
import type { BatchStep } from "#server/utils/batch";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { accountSuspendedMessage, accountUnsuspendedMessage, authorRestoredMessage, authorRevokedMessage } from "./accounts.emails";
import type { AccountActionEmailOptions } from "./accounts.emails";
import { accountStateError, protectedAdminAccountError, userNotFoundError } from "./accounts.errors";
import { toAdminUserItem, toAdminUserView } from "./admin-users.mappers";

// The admin's view of accounts and what they do about one (M28, decision 0068): suspend or lift, revoke or restore an
// author. Each caller has passed the policy. Each action is one batch: the guarded change, an audit row and an email.

interface DecorateOptions {
  db: Db;
  accounts: AdminAccount[];
}

/** The page's accounts with what other features know about them: one read each, not one per row. */
async function decorate(options: DecorateOptions) {
  const { db, accounts } = options;
  const userIds = accounts.map((account) => account.id);
  const [profiles, publicNames, courseCounts] = await Promise.all([
    getBoardProfiles({ db, userIds }),
    getPublicNames({ db, userIds }),
    countCoursesByOwner({ db, ownerIds: userIds }),
  ]);
  return accounts.map((account) => ({
    account,
    nickname: profiles.get(account.id)?.nickname ?? null,
    publicName: publicNames.get(account.id) ?? null,
    courseCount: courseCounts.get(account.id) ?? 0,
  }));
}

export async function listUsersForAdmin(options: { db: Db; input: AdminUserListInput }): Promise<AdminUserListView> {
  const { db, input } = options;
  const { page, search, filter } = input;
  const limit = ADMIN_USERS_PER_PAGE;
  const alsoIds = search === "" ? [] : [userIdsWithNicknameLike({ db, search }), userIdsWithPublicNameLike({ db, search })];
  const query = { db, search, alsoIds, filter };
  const [accounts, total] = await Promise.all([listAdminAccounts({ ...query, limit, offset: (page - 1) * limit }), countAdminAccounts(query)]);
  const rows = await decorate({ db, accounts });
  return { users: rows.map(toAdminUserItem), page, pageCount: Math.max(1, Math.ceil(total / limit)), total };
}

export async function getUserForAdmin(options: { db: Db; userId: string }): Promise<AdminUserView> {
  const { db, userId } = options;
  const account = await findAdminAccount(options);
  if (!account) throw userNotFoundError();
  const [[item], applications, openReports] = await Promise.all([
    decorate({ db, accounts: [account] }),
    listApplicationsOfUser({ db, userId }),
    listOpenReportsAgainst({ db, userId }),
  ]);
  return toAdminUserView({ ...item!, applications, openReports });
}

export interface AdminUserActionOptions extends AdminContext {
  input: AdminUserActionInput;
}

interface ActOptions extends AdminUserActionOptions {
  action: "admin.user.suspend" | "admin.user.unsuspend" | "admin.author.revoke" | "admin.author.restore";
  /** Whether the account is in the state this action changes. The first step's SQL decides again. */
  applies: (account: AdminAccount) => boolean;
  /** The first step must be the guarded change. */
  steps: BatchStep[];
  message: (options: AccountActionEmailOptions) => EmailPayload;
}

async function act(options: ActOptions): Promise<AdminUserView> {
  const { db, actorId, requestId, siteOrigin, afterCommit, now, input, action, applies, steps, message } = options;
  const { userId, reason } = input;

  /** The account when this admin may do this to it now, or the refusal that says why not. */
  async function requireTarget() {
    const account = await findAdminAccount({ db, userId });
    if (!account) throw userNotFoundError();
    if (account.isAdmin || account.id === actorId) throw protectedAdminAccountError();
    if (!applies(account)) throw accountStateError();
    return account;
  }

  const { email: to } = await requireTarget();
  const email = outboxMessageStatement({ db, message: { kind: "email", payload: message({ to, siteOrigin, reason }) }, now });
  try {
    await runBatch({
      db,
      steps: [
        ...steps,
        // Never the reason: audit rows outlive the account and hold no typed text.
        { statement: auditEventStatement({ db, actorId, action, targetType: "user", targetId: userId, requestId, now }) },
        { statement: email.statement },
      ],
    });
  } catch (error) {
    if (!isBatchGuardError(error)) throw error;
    // Another admin, or a deleted account, came first.
    await requireTarget();
    throw accountStateError();
  }
  afterCommit([email.id]);
  return getUserForAdmin({ db, userId });
}

/** Signs the user out everywhere and keeps them out, whatever the sign-in method. Points and certificates stay. */
export async function suspendUser(options: AdminUserActionOptions) {
  const { db, actorId, now, input } = options;
  const { userId, reason } = input;
  return act({
    ...options,
    action: "admin.user.suspend",
    applies: (account) => account.suspendedAt === null,
    steps: [
      { statement: suspendUserStatement({ db, userId, reason, suspendedBy: actorId, now }), expectRows: 1 },
      { statement: deleteUserSessionsStatement({ db, userId }) },
    ],
    message: accountSuspendedMessage,
  });
}

export async function unsuspendUser(options: AdminUserActionOptions) {
  const { db, input } = options;
  return act({
    ...options,
    action: "admin.user.unsuspend",
    applies: (account) => account.suspendedAt !== null,
    steps: [{ statement: unsuspendUserStatement({ db, userId: input.userId }), expectRows: 1 }],
    message: accountUnsuspendedMessage,
  });
}

/** Takes the author area, API keys and device uploads away. Deletes nothing: their courses only leave the catalog. */
export async function revokeAuthor(options: AdminUserActionOptions) {
  const { db, input } = options;
  return act({
    ...options,
    action: "admin.author.revoke",
    applies: (account) => account.authorStatus === "active",
    steps: [{ statement: revokeAuthorStatement({ db, userId: input.userId, reason: input.reason }), expectRows: 1 }],
    message: authorRevokedMessage,
  });
}

export async function restoreAuthor(options: AdminUserActionOptions) {
  const { db, input } = options;
  return act({
    ...options,
    action: "admin.author.restore",
    applies: (account) => account.authorStatus === "revoked",
    steps: [{ statement: restoreAuthorStatement({ db, userId: input.userId }), expectRows: 1 }],
    message: authorRestoredMessage,
  });
}
