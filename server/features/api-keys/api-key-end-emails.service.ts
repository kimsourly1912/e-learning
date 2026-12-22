import { listKeysDueForEndEmail, markEndEmailMadeStatement } from "#server/auth/api-key-rows";
import type { KeyDueForEndEmail } from "#server/auth/api-key-rows";
import { outboxMessageStatement } from "#server/features/outbox";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { logError, logInfo } from "#server/utils/log";
import { keyEndsMessage } from "./api-keys.emails";

// The api-keys:end-emails job (decision 0075): one email to a key's owner before the key ends. Only the task calls this.

/** Keys one run handles; the next fire, five minutes later, takes the rest. */
const KEYS_PER_RUN = 50;

export interface ApiKeyEndEmailsOptions {
  db: Db;
  /** From NUXT_PUBLIC_SITE_URL, no trailing slash. */
  siteOrigin: string;
  now: number;
}

export interface ApiKeyEndEmailsResult {
  made: number;
  skipped: number;
}

/**
 * Queues the email for each due key; outbox:deliver sends it. The key's mark and the email are one batch, so a key has
 * both or neither, and a second run finds the mark. A key another run took, or that was revoked since the read, is
 * skipped. A failed key doesn't stop the others and stays due; the job fails afterwards, so job_runs records it.
 */
export async function sendApiKeyEndEmails(options: ApiKeyEndEmailsOptions): Promise<ApiKeyEndEmailsResult> {
  const { db, siteOrigin, now } = options;
  const result: ApiKeyEndEmailsResult = { made: 0, skipped: 0 };
  let failed = 0;

  for (const key of await listKeysDueForEndEmail({ db, now, limit: KEYS_PER_RUN })) {
    try {
      await makeEndEmail({ db, siteOrigin, now, key });
      result.made += 1;
    } catch (error) {
      if (isBatchGuardError(error)) {
        result.skipped += 1;
        continue;
      }
      failed += 1;
      logError({ message: "API key end email failed", error, fields: { keyId: key.id } });
    }
  }

  if (result.made + result.skipped + failed > 0) logInfo({ message: "API key end emails", fields: { ...result, failed } });
  if (failed > 0) throw new Error(`API key end emails failed: ${failed}`);
  return result;
}

async function makeEndEmail(options: ApiKeyEndEmailsOptions & { key: KeyDueForEndEmail }) {
  const { db, siteOrigin, now, key } = options;
  // The table refuses a key without an expiry and the read compares it, so this only satisfies the type.
  if (!key.expiresAt) throw new Error("API key without an expiry");
  const payload = keyEndsMessage({ to: key.ownerEmail, siteOrigin, keyName: key.name ?? "", expiresAt: key.expiresAt.getTime() });
  await runBatch({
    db,
    steps: [
      { statement: markEndEmailMadeStatement({ db, keyId: key.id, now }), expectRows: 1 },
      { statement: outboxMessageStatement({ db, message: { kind: "email", payload }, now }).statement },
    ],
  });
}
