import * as v from "valibot";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { emailHash } from "#server/utils/email-hash";
import { newId } from "#server/utils/ids";
import { logError, logInfo, safeErrorMessage } from "#server/utils/log";
import { cambodiaLocalDate } from "#server/utils/time";
import {
  claimMessageStatement,
  countAccountEmails,
  countAccountEmailStatement,
  deleteAccountEmailCountsBeforeStatement,
  deleteEmailsToStatement,
  deleteOldMessagesStatement,
  insertOutboxStatement,
  listDueMessages,
  markFailedStatement,
  markSentStatement,
} from "./outbox.repository";
import { ACCOUNT_EMAILS_PER_DAY, isOutOfAttempts, outboxCleanupCutoffs, retryDelayMs } from "./outbox.rules";
import { emailPayloadSchema, r2DeletePayloadSchema } from "./outbox.types";
import type { DeliverResult, EmailPayload, OutboxMessage, OutboxSenders } from "./outbox.types";

/** How long one delivery may hold a message before another may try it. */
const SEND_LEASE_MS = 2 * 60 * 1000;
/** A send that takes longer counts as failed, well before the lease runs out. */
const DEFAULT_SEND_TIMEOUT_MS = 60 * 1000;
const DEFAULT_BATCH_LIMIT = 25;

export interface OutboxStatementOptions {
  db: Db;
  message: OutboxMessage;
  now: number;
}

/**
 * The insert for one outbox message. Put it in the same runBatch as the change it belongs to:
 * if the batch rolls back, the message never exists, so nothing is sent.
 */
export function outboxMessageStatement(options: OutboxStatementOptions) {
  const { db, message, now } = options;
  const id = newId();
  const statement = insertOutboxStatement({
    db,
    id,
    kind: message.kind,
    payloadJson: JSON.stringify(message.payload),
    now,
  });
  return { id, statement };
}

export interface QueueAccountEmailOptions {
  db: Db;
  payload: EmailPayload;
  now: number;
}

/**
 * Queues an account email (verification, reset, "you already have an account"), at most ACCOUNT_EMAILS_PER_DAY a day to one address. The count and the message
 * are one batch, so two requests at once can't pass the limit. Over it, nothing is queued and this returns null: the
 * caller answers as if it was sent, so nobody learns which addresses have an account.
 */
export async function queueAccountEmail(options: QueueAccountEmailOptions): Promise<string | null> {
  const { db, payload, now } = options;
  const addressHash = await emailHash(payload.to);
  const { id, statement } = outboxMessageStatement({ db, message: { kind: "email", payload }, now });
  const count = countAccountEmailStatement({ db, addressHash, day: cambodiaLocalDate(now), max: ACCOUNT_EMAILS_PER_DAY });
  try {
    await runBatch({ db, steps: [{ statement: count, expectRows: 1 }, { statement }] });
  } catch (error) {
    if (!isBatchGuardError(error)) throw error;
    logInfo({ message: "account email not queued: daily limit for its address" });
    return null;
  }
  return id;
}

/** Whether queueAccountEmail would still queue an email to this address today. A sign-up asks before it replaces an account. */
export async function hasAccountEmailsLeft(options: { db: Db; email: string; now: number }) {
  const { db, email, now } = options;
  const queued = await countAccountEmails({ db, addressHash: await emailHash(email), day: cambodiaLocalDate(now) });
  return queued < ACCOUNT_EMAILS_PER_DAY;
}

interface SendOptions {
  senders: OutboxSenders;
  kind: string;
  payloadJson: string;
}

async function send(options: SendOptions) {
  const { senders, kind, payloadJson } = options;
  const payload: unknown = JSON.parse(payloadJson);
  if (kind === "email") return senders.email(v.parse(emailPayloadSchema, payload));
  if (kind === "r2_delete") return senders.r2Delete(v.parse(r2DeletePayloadSchema, payload));
  throw new Error(`Unknown outbox kind: ${kind}`);
}

interface WithTimeoutOptions {
  work: Promise<void>;
  timeoutMs: number;
}

/** Fails with OUTBOX_SEND_TIMEOUT if the work takes longer. The work itself is not stopped. */
async function withTimeout(options: WithTimeoutOptions) {
  const { work, timeoutMs } = options;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("OUTBOX_SEND_TIMEOUT")), timeoutMs);
  });
  try {
    await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export interface DeliverOutboxOptions {
  db: Db;
  senders: OutboxSenders;
  now: number;
  /** Only these messages; used right after commit for the messages a request wrote. */
  ids?: string[];
  limit?: number;
  /** Tests shorten this; it must stay below the send lease. */
  sendTimeoutMs?: number;
}

/**
 * Sends due messages, at least once each. Each message is claimed with a guarded update first,
 * so two deliveries running together never send the same message at the same time.
 * Failures back off and become "dead" after the last attempt. Never logs payloads (they may hold links).
 */
export async function deliverOutbox(options: DeliverOutboxOptions): Promise<DeliverResult> {
  const { db, senders, now, ids, limit = DEFAULT_BATCH_LIMIT, sendTimeoutMs = DEFAULT_SEND_TIMEOUT_MS } = options;
  const result: DeliverResult = { sent: 0, failed: 0, skipped: 0 };
  if (ids && ids.length === 0) return result;

  const due = await listDueMessages({ db, now, limit, ids });
  for (const message of due) {
    const lockUntil = now + SEND_LEASE_MS;
    try {
      await runBatch({
        db,
        steps: [{ statement: claimMessageStatement({ db, id: message.id, now, lockUntil }), expectRows: 1 }],
      });
    } catch (error) {
      if (isBatchGuardError(error)) {
        result.skipped += 1;
        continue;
      }
      throw error;
    }

    try {
      await withTimeout({ work: send({ senders, kind: message.kind, payloadJson: message.payloadJson }), timeoutMs: sendTimeoutMs });
      await runBatch({ db, steps: [{ statement: markSentStatement({ db, id: message.id, now: Date.now() }) }] });
      result.sent += 1;
    } catch (error) {
      const attempts = message.attempts + 1;
      const dead = isOutOfAttempts(attempts);
      const text = safeErrorMessage(error);
      await runBatch({
        db,
        steps: [{
          statement: markFailedStatement({
            db,
            id: message.id,
            claimedLockUntil: lockUntil,
            attempts,
            nextAttemptAt: now + retryDelayMs(attempts),
            dead,
            error: text,
          }),
        }],
      });
      logError({
        message: "outbox delivery failed",
        error,
        fields: { outboxId: message.id, kind: message.kind, attempts, dead },
      });
      result.failed += 1;
    }
  }
  return result;
}

/** The statement that drops every email to this address, for the caller's batch (account deletion, M13). */
export function outboxEmailsToStatement(options: { db: Db; email: string }) {
  return deleteEmailsToStatement(options);
}

/** The daily job's outbox step (M13): deletes old sent and dead messages, and the email counts of past days. */
export async function deleteOldOutboxMessages(options: { db: Db; now: number }) {
  const { db, now } = options;
  await runBatch({
    db,
    steps: [
      { statement: deleteOldMessagesStatement({ db, ...outboxCleanupCutoffs(now) }) },
      { statement: deleteAccountEmailCountsBeforeStatement({ db, day: cambodiaLocalDate(now) }) },
    ],
  });
}
