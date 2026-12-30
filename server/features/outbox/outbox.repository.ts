import { and, eq, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { accountEmailCounts, outboxMessages } from "#server/db/schema/outbox";
import type { Db } from "#server/utils/db";

// Reads run; writes return statements for runBatch.

export interface InsertOutboxOptions {
  db: Db;
  id: string;
  kind: "email" | "r2_delete";
  payloadJson: string;
  now: number;
}

export function insertOutboxStatement(options: InsertOutboxOptions) {
  const { db, id, kind, payloadJson, now } = options;
  return db.insert(outboxMessages).values({ id, kind, payloadJson, nextAttemptAt: now, createdAt: now });
}

export interface CountAccountEmailOptions {
  db: Db;
  addressHash: string;
  /** The Cambodia date. */
  day: string;
  max: number;
}

/** Counts one more account email to this address today. Changes zero rows once `max` are counted. */
export function countAccountEmailStatement(options: CountAccountEmailOptions) {
  const { db, addressHash, day, max } = options;
  return db
    .insert(accountEmailCounts)
    .values({ addressHash, day, queued: 1 })
    .onConflictDoUpdate({
      target: [accountEmailCounts.addressHash, accountEmailCounts.day],
      set: { queued: sql`${accountEmailCounts.queued} + 1` },
      setWhere: lt(accountEmailCounts.queued, max),
    });
}

/** How many account emails were queued to this address on this day. */
export async function countAccountEmails(options: { db: Db; addressHash: string; day: string }) {
  const { db, addressHash, day } = options;
  const row = await db
    .select({ queued: accountEmailCounts.queued })
    .from(accountEmailCounts)
    .where(and(eq(accountEmailCounts.addressHash, addressHash), eq(accountEmailCounts.day, day)))
    .get();
  return row?.queued ?? 0;
}

export function deleteAccountEmailCountsBeforeStatement(options: { db: Db; day: string }) {
  const { db, day } = options;
  return db.delete(accountEmailCounts).where(lt(accountEmailCounts.day, day));
}

export interface ListDueOptions {
  db: Db;
  now: number;
  limit: number;
  /** Only these messages (the ones a request just wrote). */
  ids?: string[];
}

function dueCondition(now: number) {
  return and(
    eq(outboxMessages.status, "pending"),
    lte(outboxMessages.nextAttemptAt, now),
    or(isNull(outboxMessages.lockUntil), lte(outboxMessages.lockUntil, now)),
  );
}

export function listDueMessages(options: ListDueOptions) {
  const { db, now, limit, ids } = options;
  const where = ids ? and(dueCondition(now), inArray(outboxMessages.id, ids)) : dueCondition(now);
  return db.select().from(outboxMessages).where(where).orderBy(outboxMessages.nextAttemptAt).limit(limit).all();
}

export interface ClaimMessageOptions {
  db: Db;
  id: string;
  now: number;
  lockUntil: number;
}

/** Locks one due message for one delivery. Changes zero rows if another delivery has it. */
export function claimMessageStatement(options: ClaimMessageOptions) {
  const { db, id, now, lockUntil } = options;
  return db
    .update(outboxMessages)
    .set({ lockUntil })
    .where(and(eq(outboxMessages.id, id), dueCondition(now)));
}

export interface MarkSentOptions {
  db: Db;
  id: string;
  now: number;
}

/**
 * Records a successful send. Only a pending message changes: once a message is sent, nothing turns
 * it back. A delivery whose lease ran out may still record its success (the message did go out).
 */
export function markSentStatement(options: MarkSentOptions) {
  const { db, id, now } = options;
  return db
    .update(outboxMessages)
    .set({ status: "sent", sentAt: now, lockUntil: null, lastError: null })
    .where(and(eq(outboxMessages.id, id), eq(outboxMessages.status, "pending")));
}

export interface MarkFailedOptions {
  db: Db;
  id: string;
  /** The lock_until this delivery claimed. The write changes nothing if another delivery has the message now. */
  claimedLockUntil: number;
  attempts: number;
  nextAttemptAt: number;
  dead: boolean;
  error: string;
}

/**
 * Records a failed send, only while this delivery still holds the message: if its lease ran out and
 * another delivery took over (or already sent it), this changes nothing.
 */
export function markFailedStatement(options: MarkFailedOptions) {
  const { db, id, claimedLockUntil, attempts, nextAttemptAt, dead, error } = options;
  return db
    .update(outboxMessages)
    .set({
      status: dead ? "dead" : "pending",
      attempts,
      nextAttemptAt,
      lockUntil: null,
      lastError: error.slice(0, 500),
    })
    .where(and(eq(outboxMessages.id, id), eq(outboxMessages.status, "pending"), eq(outboxMessages.lockUntil, claimedLockUntil)));
}

export function getOutboxMessage(options: { db: Db; id: string }) {
  const { db, id } = options;
  return db.select().from(outboxMessages).where(eq(outboxMessages.id, id)).get();
}

export interface DeleteEmailsToOptions {
  db: Db;
  email: string;
}

/**
 * Every email message to this address, sent or not (account deletion, M13): an unsent one is never sent, and no row
 * keeps the address. Emails are compared without case.
 */
export function deleteEmailsToStatement(options: DeleteEmailsToOptions) {
  const { db, email } = options;
  return db
    .delete(outboxMessages)
    .where(and(eq(outboxMessages.kind, "email"), sql`lower(json_extract(${outboxMessages.payloadJson}, '$.to')) = ${email.toLowerCase()}`));
}

export interface DeleteOldMessagesOptions {
  db: Db;
  sentBefore: number;
  deadCreatedBefore: number;
}

/** Sent messages sent before `sentBefore`, and dead ones made before `deadCreatedBefore`. Pending ones always stay. */
export function deleteOldMessagesStatement(options: DeleteOldMessagesOptions) {
  const { db, sentBefore, deadCreatedBefore } = options;
  return db.delete(outboxMessages).where(or(
    and(eq(outboxMessages.status, "sent"), lte(outboxMessages.sentAt, sentBefore)),
    and(eq(outboxMessages.status, "dead"), lte(outboxMessages.createdAt, deadCreatedBefore)),
  ));
}
