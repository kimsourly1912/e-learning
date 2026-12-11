import { and, eq, inArray, isNull, lte, or } from "drizzle-orm";
import { outboxMessages } from "#server/db/schema/outbox";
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

export function markSentStatement(options: MarkSentOptions) {
  const { db, id, now } = options;
  return db
    .update(outboxMessages)
    .set({ status: "sent", sentAt: now, lockUntil: null, lastError: null })
    .where(eq(outboxMessages.id, id));
}

export interface MarkFailedOptions {
  db: Db;
  id: string;
  attempts: number;
  nextAttemptAt: number;
  dead: boolean;
  error: string;
}

export function markFailedStatement(options: MarkFailedOptions) {
  const { db, id, attempts, nextAttemptAt, dead, error } = options;
  return db
    .update(outboxMessages)
    .set({
      status: dead ? "dead" : "pending",
      attempts,
      nextAttemptAt,
      lockUntil: null,
      lastError: error.slice(0, 500),
    })
    .where(eq(outboxMessages.id, id));
}

export function getOutboxMessage(options: { db: Db; id: string }) {
  const { db, id } = options;
  return db.select().from(outboxMessages).where(eq(outboxMessages.id, id)).get();
}
