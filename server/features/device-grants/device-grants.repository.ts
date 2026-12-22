import { and, eq, gt, isNull, lte, min, or, sql } from "drizzle-orm";
import { deviceGrants } from "#server/db/schema/device-grants";
import type { Db } from "#server/utils/db";

// Reads run; writes return statements for the service's batch. Every write that moves a grant on names the state it
// moves from, and the service expects exactly one row, so two calls at once can't both win.

export type DeviceGrantRow = typeof deviceGrants.$inferSelect;

export interface InsertGrantOptions {
  db: Db;
  id: string;
  deviceCodeHash: string;
  userCode: string;
  createdIpHash: string;
  now: number;
  codeExpiresAt: number;
}

export function insertGrantStatement(options: InsertGrantOptions) {
  const { db, id, deviceCodeHash, userCode, createdIpHash, now, codeExpiresAt } = options;
  return db.insert(deviceGrants).values({ id, deviceCodeHash, userCode, createdIpHash, createdAt: now, codeExpiresAt });
}

/** Closes the codes nobody decided in time, which frees their letters. */
export function expireOldCodesStatement(options: { db: Db; now: number }) {
  const { db, now } = options;
  return db.update(deviceGrants).set({ status: "expired" }).where(and(eq(deviceGrants.status, "pending"), lte(deviceGrants.codeExpiresAt, now)));
}

/**
 * Changes nothing, but counts one row only while the grant's IP has at most `max` waiting codes, this one included: the
 * guard after the insert, in the same batch, so codes asked for at once can't pass the cap together.
 */
export function confirmOpenCodesStatement(options: { db: Db; id: string; ipHash: string; now: number; max: number }) {
  const { db, id, ipHash, now, max } = options;
  const open = db.$count(deviceGrants, and(eq(deviceGrants.status, "pending"), eq(deviceGrants.createdIpHash, ipHash), gt(deviceGrants.codeExpiresAt, now)));
  return db.update(deviceGrants).set({ status: sql`${deviceGrants.status}` }).where(and(eq(deviceGrants.id, id), lte(open, max)));
}

/** When the IP's next waiting code expires, or null. */
export async function findNextCodeExpiry(options: { db: Db; ipHash: string; now: number }) {
  const { db, ipHash, now } = options;
  const row = await db
    .select({ at: min(deviceGrants.codeExpiresAt) })
    .from(deviceGrants)
    .where(and(eq(deviceGrants.status, "pending"), eq(deviceGrants.createdIpHash, ipHash), gt(deviceGrants.codeExpiresAt, now)))
    .get();
  return row?.at ?? null;
}

export function findGrantByDeviceCode(options: { db: Db; deviceCodeHash: string }) {
  const { db, deviceCodeHash } = options;
  return db.select().from(deviceGrants).where(eq(deviceGrants.deviceCodeHash, deviceCodeHash)).get();
}

function openCode(options: { userCode: string; now: number }) {
  const { userCode, now } = options;
  return and(eq(deviceGrants.userCode, userCode), eq(deviceGrants.status, "pending"), gt(deviceGrants.codeExpiresAt, now));
}

export function findOpenGrant(options: { db: Db; userCode: string; now: number }) {
  const { db, ...code } = options;
  return db.select().from(deviceGrants).where(openCode(code)).get();
}

function usableToken(now: number) {
  return and(eq(deviceGrants.status, "approved"), gt(deviceGrants.tokenExpiresAt, now));
}

/** The approved grant of an upload token that is neither used nor expired. */
export function findGrantByUploadToken(options: { db: Db; uploadTokenHash: string; now: number }) {
  const { db, uploadTokenHash, now } = options;
  return db.select().from(deviceGrants).where(and(eq(deviceGrants.uploadTokenHash, uploadTokenHash), usableToken(now))).get();
}

export function findUsableGrant(options: { db: Db; id: string; now: number }) {
  const { db, id, now } = options;
  return db.select({ id: deviceGrants.id }).from(deviceGrants).where(and(eq(deviceGrants.id, id), usableToken(now))).get();
}

/** Records a poll; zero rows when the last one was less than `minGapMs` ago. */
export function recordPollStatement(options: { db: Db; id: string; now: number; minGapMs: number }) {
  const { db, id, now, minGapMs } = options;
  return db
    .update(deviceGrants)
    .set({ lastPolledAt: now })
    .where(and(eq(deviceGrants.id, id), or(isNull(deviceGrants.lastPolledAt), lte(deviceGrants.lastPolledAt, now - minGapMs))));
}

export interface ApproveGrantOptions {
  db: Db;
  userCode: string;
  approvedBy: string;
  target: { courseId: string; version: number; updateId: string | null } | null;
  now: number;
}

export function approveGrantStatement(options: ApproveGrantOptions) {
  const { db, userCode, approvedBy, target, now } = options;
  return db
    .update(deviceGrants)
    .set({
      status: "approved",
      approvedBy,
      targetCourseId: target?.courseId ?? null,
      targetVersion: target?.version ?? null,
      targetUpdateId: target?.updateId ?? null,
    })
    .where(openCode({ userCode, now }));
}

export function denyGrantStatement(options: { db: Db; userCode: string; now: number }) {
  const { db, ...code } = options;
  return db.update(deviceGrants).set({ status: "denied" }).where(openCode(code));
}

/** Gives the grant its token, once: zero rows when it already has one, isn't approved or its code has expired. */
export function issueTokenStatement(options: { db: Db; id: string; uploadTokenHash: string; tokenExpiresAt: number; now: number }) {
  const { db, id, uploadTokenHash, tokenExpiresAt, now } = options;
  return db
    .update(deviceGrants)
    .set({ uploadTokenHash, tokenExpiresAt })
    .where(and(eq(deviceGrants.id, id), eq(deviceGrants.status, "approved"), isNull(deviceGrants.uploadTokenHash), gt(deviceGrants.codeExpiresAt, now)));
}

/** Uses the token up. Goes in the batch that saves the course, expecting one row. */
export function useGrantStatement(options: { db: Db; id: string; now: number }) {
  const { db, id, now } = options;
  return db.update(deviceGrants).set({ status: "used" }).where(and(eq(deviceGrants.id, id), usableToken(now)));
}

/** Grants whose token, or else code, expired at or before `before`, whatever became of them. */
export function deleteOldGrantsStatement(options: { db: Db; before: number }) {
  const { db, before } = options;
  return db.delete(deviceGrants).where(lte(sql`coalesce(${deviceGrants.tokenExpiresAt}, ${deviceGrants.codeExpiresAt})`, before));
}
