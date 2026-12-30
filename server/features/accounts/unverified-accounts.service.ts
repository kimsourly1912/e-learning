import {
  deleteUnverifiedUserStatement,
  deleteUserVerificationsStatement,
  findUnverifiedAccount,
  listUnverifiedAccounts,
} from "#server/auth/account-rows";
import { forgetUserInAuditStatement } from "#server/features/audit";
import { hasAccountEmailsLeft, outboxEmailsToStatement } from "#server/features/outbox";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { isForeignKeyViolation } from "#server/utils/db-errors";
import { UNVERIFIED_ACCOUNTS_PER_PAGE, UNVERIFIED_ACCOUNTS_PER_RUN, unverifiedCutoff } from "./accounts.rules";

// Accounts whose email nobody verified (decision 0091). They can't sign in; a new sign-up or a Google sign-in for the
// same address replaces them, and the daily cleanup deletes the rest. All three use the one removal below.

export interface RemoveUnverifiedAccountOptions {
  db: Db;
  userId: string;
  email: string;
}

/**
 * Deletes the account and what else holds its id or address, in one batch. The delete itself asks for a row that is still
 * unverified, so a verification that lands first wins and nothing at all is deleted. Also refused by the delete: an
 * admin, a suspended account, anyone who was made an author and a course owner (`courses.owner_id` is `restrict`).
 * Returns whether the account was deleted.
 */
export async function removeUnverifiedAccount(options: RemoveUnverifiedAccountOptions) {
  const { db, userId, email } = options;
  try {
    await runBatch({
      db,
      steps: [
        { statement: outboxEmailsToStatement({ db, email }) },
        { statement: forgetUserInAuditStatement({ db, userId }) },
        { statement: deleteUserVerificationsStatement({ db, userId }) },
        { statement: deleteUnverifiedUserStatement({ db, userId }), expectRows: 1 },
      ],
    });
    return true;
  } catch (error) {
    if (isBatchGuardError(error) || isForeignKeyViolation(error)) return false;
    throw error;
  }
}

/**
 * Before a sign-up: removes the address's unverified account, so the sign-up makes a new one with its own password. When
 * the address has had its emails for today it removes nothing: no new link could be sent, and the last one must keep
 * working.
 */
export async function makeRoomForSignUp(options: { db: Db; email: string; now: number }) {
  const { db, email, now } = options;
  const existing = await findUnverifiedAccount({ db, email });
  if (!existing || !(await hasAccountEmailsLeft({ db, email, now }))) return;
  await removeUnverifiedAccount({ db, ...existing });
}

/** Before a Google sign-in with this Google-verified address. No email is needed, so the daily limit doesn't matter. */
export async function makeRoomForGoogle(options: { db: Db; email: string }) {
  const { db, email } = options;
  const existing = await findUnverifiedAccount({ db, email });
  if (existing) await removeUnverifiedAccount({ db, ...existing });
}

/**
 * The daily job's step: deletes accounts still unverified after 24 hours, one batch each, at most
 * UNVERIFIED_ACCOUNTS_PER_RUN a run (the next run takes the rest). `skipped` counts the ones the removal refuses.
 */
export async function deleteOldUnverifiedAccounts(options: { db: Db; now: number }) {
  const { db, now } = options;
  const createdUntil = unverifiedCutoff(now);
  const result = { deleted: 0, skipped: 0 };
  let afterId = "";
  while (result.deleted < UNVERIFIED_ACCOUNTS_PER_RUN) {
    const page = await listUnverifiedAccounts({ db, createdUntil, afterId, limit: UNVERIFIED_ACCOUNTS_PER_PAGE });
    for (const account of page) {
      if (await removeUnverifiedAccount({ db, ...account })) result.deleted += 1;
      else result.skipped += 1;
    }
    const last = page.at(-1);
    if (!last || page.length < UNVERIFIED_ACCOUNTS_PER_PAGE) break;
    afterId = last.userId;
  }
  return result;
}
