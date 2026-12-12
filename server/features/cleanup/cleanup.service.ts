import { deleteExpiredSessionsStatement, deleteExpiredVerificationsStatement } from "#server/auth/account-rows";
import { deleteStaleCertificatePdfs } from "#server/features/certificates";
import { deleteUnsavedUploads } from "#server/features/courses";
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
}

/**
 * Deletes expired sessions and verification tokens, old sent and dead outbox messages, cached PDFs of certificates
 * that no longer exist and uploads nothing saved points at. A failed step doesn't stop the others; the job fails
 * afterwards (so job_runs records it and the next fire retries the day).
 */
export async function runDailyCleanup(options: DailyCleanupOptions): Promise<DailyCleanupResult> {
  const { db, files, now } = options;
  const failures: string[] = [];
  const result: DailyCleanupResult = { stalePdfsDeleted: 0, unsavedUploadsDeleted: 0 };

  async function step(name: string, run: () => Promise<void>) {
    try {
      await run();
    } catch (error) {
      failures.push(name);
      logError("cleanup step failed", error, { step: name });
    }
  }

  await step("auth", async () => {
    await runBatch({
      db,
      steps: [{ statement: deleteExpiredSessionsStatement({ db, now }) }, { statement: deleteExpiredVerificationsStatement({ db, now }) }],
    });
  });
  await step("outbox", async () => {
    await deleteOldOutboxMessages({ db, now });
  });
  await step("certificate-pdfs", async () => {
    result.stalePdfsDeleted = await deleteStaleCertificatePdfs({ db, files });
  });
  await step("uploads", async () => {
    result.unsavedUploadsDeleted = await deleteUnsavedUploads({ db, files, now });
  });

  logInfo("daily cleanup", { ...result, failures: failures.length });
  if (failures.length > 0) throw new Error(`Cleanup steps failed: ${failures.join(", ")}`);
  return result;
}
