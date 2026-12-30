import { deleteExpiredSessionsStatement, deleteExpiredVerificationsStatement } from "#server/auth/account-rows";
import { deleteOldUnverifiedAccounts } from "#server/features/accounts";
import { deleteStaleCertificatePdfs } from "#server/features/certificates";
import { deleteUnsavedUploads } from "#server/features/courses";
import { deleteOldDeviceGrants } from "#server/features/device-grants";
import { deleteOldOutboxMessages } from "#server/features/outbox";
import { runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import type { FileStore } from "#server/utils/file-store";
import { logError, logInfo } from "#server/utils/log";

// The daily cleanup job (plan M13). This feature owns no table: each step belongs to the feature that owns the rows or
// files, and every step is safe to run twice. The periods are the owner's decisions (M13): sent outbox rows after 7
// days, dead ones after 30, unsaved uploads after 7.

export interface DailyCleanupOptions {
  db: Db;
  files: FileStore;
  now: number;
}

export interface DailyCleanupResult {
  stalePdfsDeleted: number;
  unsavedUploadsDeleted: number;
  unverifiedAccountsDeleted: number;
  /** Old unverified accounts the removal refuses: an admin, a suspended account, an author, a course owner. */
  unverifiedAccountsSkipped: number;
}

/**
 * Deletes expired sessions and verification tokens, accounts nobody verified within 24 hours (decision 0091), old sent and dead outbox messages, device
 * grants a day after they ended (M26), cached PDFs of certificates
 * that no longer exist and uploads nothing saved points at. A failed step doesn't stop the others; the job fails
 * afterwards (so job_runs records it and the next fire retries the day).
 */
export async function runDailyCleanup(options: DailyCleanupOptions): Promise<DailyCleanupResult> {
  const { db, files, now } = options;
  const failures: string[] = [];
  const result: DailyCleanupResult = { stalePdfsDeleted: 0, unsavedUploadsDeleted: 0, unverifiedAccountsDeleted: 0, unverifiedAccountsSkipped: 0 };

  interface StepOptions {
    name: string;
    run: () => Promise<void>;
  }

  async function step(options: StepOptions) {
    const { name, run } = options;
    try {
      await run();
    } catch (error) {
      failures.push(name);
      logError({ message: "cleanup step failed", error, fields: { step: name } });
    }
  }

  await step({
    name: "auth",
    run: async () => {
    await runBatch({
      db,
      steps: [{ statement: deleteExpiredSessionsStatement({ db, now }) }, { statement: deleteExpiredVerificationsStatement({ db, now }) }],
    });
  },
  });
  await step({
    name: "unverified-accounts",
    run: async () => {
      const { deleted, skipped } = await deleteOldUnverifiedAccounts({ db, now });
      result.unverifiedAccountsDeleted = deleted;
      result.unverifiedAccountsSkipped = skipped;
    },
  });
  await step({
    name: "outbox",
    run: async () => {
    await deleteOldOutboxMessages({ db, now });
  },
  });
  await step({
    name: "device-grants",
    run: async () => {
      await deleteOldDeviceGrants({ db, now });
    },
  });
  await step({
    name: "certificate-pdfs",
    run: async () => {
    result.stalePdfsDeleted = await deleteStaleCertificatePdfs({ db, files });
  },
  });
  await step({
    name: "uploads",
    run: async () => {
    result.unsavedUploadsDeleted = await deleteUnsavedUploads({ db, files, now });
  },
  });

  logInfo({ message: "daily cleanup", fields: { ...result, failures: failures.length } });
  if (failures.length > 0) throw new Error(`Cleanup steps failed: ${failures.join(", ")}`);
  return result;
}
