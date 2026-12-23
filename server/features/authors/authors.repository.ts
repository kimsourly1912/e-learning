import { and, asc, count, desc, eq, inArray, isNull, lte, max, ne, or, sql } from "drizzle-orm";
import { authorApplications, authorProfiles } from "#server/db/schema/authors";
import type { Db } from "#server/utils/db";

// Reads run; writes return statements for the service's one batch.

export type ApplicationRow = typeof authorApplications.$inferSelect;

export interface UserOptions {
  db: Db;
  userId: string;
}

/** The user's newest request, or undefined (author_applications_user_idx). */
export function findNewestApplication(options: UserOptions) {
  const { db, userId } = options;
  return db
    .select()
    .from(authorApplications)
    .where(eq(authorApplications.userId, userId))
    .orderBy(desc(authorApplications.createdAt), desc(authorApplications.id))
    .limit(1)
    .get();
}

/** Every request the user made, newest first. */
export function listApplicationRowsOfUser(options: UserOptions) {
  const { db, userId } = options;
  return db
    .select()
    .from(authorApplications)
    .where(eq(authorApplications.userId, userId))
    .orderBy(desc(authorApplications.createdAt), desc(authorApplications.id))
    .all();
}

/** When the user was last rejected, or null. */
export async function findLastRejectedAt(options: UserOptions) {
  const { db, userId } = options;
  const row = await db
    .select({ at: max(authorApplications.decidedAt) })
    .from(authorApplications)
    .where(and(eq(authorApplications.userId, userId), eq(authorApplications.status, "rejected")))
    .get();
  return row?.at ?? null;
}

export function findApplication(options: { db: Db; id: string }) {
  const { db, id } = options;
  return db.select().from(authorApplications).where(eq(authorApplications.id, id)).get();
}

export interface InsertApplicationOptions extends UserOptions {
  id: string;
  publicName: string;
  teaches: string;
  sampleUrl: string | null;
  now: number;
}

/** A second waiting request of the same user fails on author_applications_one_pending. */
export function insertApplicationStatement(options: InsertApplicationOptions) {
  const { db, id, userId, publicName, teaches, sampleUrl, now } = options;
  return db.insert(authorApplications).values({ id, userId, publicName, teaches, sampleUrl, createdAt: now, updatedAt: now });
}

interface CloseApplicationOptions {
  db: Db;
  id: string;
  expectedVersion: number;
  now: number;
}

function stillPending(options: CloseApplicationOptions) {
  const { id, expectedVersion } = options;
  return and(eq(authorApplications.id, id), eq(authorApplications.version, expectedVersion), eq(authorApplications.status, "pending"));
}

const nextVersion = sql`${authorApplications.version} + 1`;

export function withdrawApplicationStatement(options: CloseApplicationOptions) {
  const { db, now } = options;
  return db.update(authorApplications).set({ status: "withdrawn", version: nextVersion, updatedAt: now }).where(stillPending(options));
}

export interface DecideApplicationOptions extends CloseApplicationOptions {
  status: "approved" | "rejected";
  decidedBy: string;
  /** Required for a rejection, null for an approval. */
  reason: string | null;
}

export function decideApplicationStatement(options: DecideApplicationOptions) {
  const { db, status, decidedBy, reason, now } = options;
  return db
    .update(authorApplications)
    .set({ status, decidedBy, decidedAt: now, decisionReason: reason, version: nextVersion, updatedAt: now })
    .where(stillPending(options));
}

/** Approves the user's waiting request, if there is one: zero or one row (a grant by email). */
export function approvePendingOfUserStatement(options: UserOptions & { decidedBy: string; now: number }) {
  const { db, userId, decidedBy, now } = options;
  return db
    .update(authorApplications)
    .set({ status: "approved", decidedBy, decidedAt: now, version: nextVersion, updatedAt: now })
    .where(and(eq(authorApplications.userId, userId), eq(authorApplications.status, "pending")));
}

export interface ListApplicationsOptions {
  db: Db;
  limit: number;
  offset: number;
}

/** The admin's list: waiting ones first, oldest first; then the rest, last changed first. */
export function listApplications(options: ListApplicationsOptions) {
  const { db, limit, offset } = options;
  const pending = sql`${authorApplications.status} = 'pending'`;
  return db
    .select({
      id: authorApplications.id,
      status: authorApplications.status,
      publicName: authorApplications.publicName,
      createdAt: authorApplications.createdAt,
      decidedAt: authorApplications.decidedAt,
    })
    .from(authorApplications)
    .orderBy(
      sql`case when ${pending} then 0 else 1 end`,
      sql`case when ${pending} then ${authorApplications.createdAt} end`,
      desc(authorApplications.updatedAt),
      asc(authorApplications.id),
    )
    .limit(limit)
    .offset(offset)
    .all();
}

export async function countApplications(db: Db) {
  const row = await db
    .select({ total: count(), pending: sql<number>`coalesce(sum(${authorApplications.status} = 'pending'), 0)` })
    .from(authorApplications)
    .get();
  return { total: Number(row?.total ?? 0), pending: Number(row?.pending ?? 0) };
}

export function findAuthorProfile(options: UserOptions) {
  const { db, userId } = options;
  return db.select().from(authorProfiles).where(eq(authorProfiles.userId, userId)).get();
}

/** Whether an author other than this user holds the name key. A revoked author's profile still counts. */
export async function isPublicNameKeyTaken(options: UserOptions & { publicNameKey: string }) {
  const { db, userId, publicNameKey } = options;
  const row = await db
    .select({ userId: authorProfiles.userId })
    .from(authorProfiles)
    .where(and(eq(authorProfiles.publicNameKey, publicNameKey), ne(authorProfiles.userId, userId)))
    .get();
  return row !== undefined;
}

/** Public names of these users. The ids travel as one JSON parameter: D1 allows 100 bound parameters per statement. */
export function listPublicNames(options: { db: Db; userIds: string[] }) {
  const { db, userIds } = options;
  return db
    .select({ userId: authorProfiles.userId, publicName: authorProfiles.publicName })
    .from(authorProfiles)
    .where(inArray(authorProfiles.userId, sql`(select value from json_each(${JSON.stringify(userIds)}))`))
    .all();
}

/** Ids of users whose public name contains this text, as a subquery for the admin's account search. */
export function publicNameLikeQuery(options: { db: Db; search: string }) {
  const { db, search } = options;
  return db.select({ userId: authorProfiles.userId }).from(authorProfiles).where(sql`instr(lower(${authorProfiles.publicName}), lower(${search})) > 0`);
}

/** The profile of a new author. A bio written earlier stays. A name key another author holds fails on its unique index. */
export function upsertAuthorProfileStatement(options: UserOptions & { publicName: string; publicNameKey: string; now: number }) {
  const { db, userId, publicName, publicNameKey, now } = options;
  return db
    .insert(authorProfiles)
    .values({ userId, publicName, publicNameKey, updatedAt: now })
    .onConflictDoUpdate({
      target: authorProfiles.userId,
      set: { publicName, publicNameKey, publicNameChangedAt: null, version: sql`${authorProfiles.version} + 1`, updatedAt: now },
    });
}

export interface UpdateAuthorProfileOptions extends UserOptions {
  expectedVersion: number;
  bio: string;
  /** The new name, or null when the name stays. */
  newName: { publicName: string; publicNameKey: string } | null;
  /** A name changed after this moment can't change yet. */
  changedBefore: number;
  now: number;
}

/**
 * Zero rows (the caller guards) for a stale version, and for a new name before the wait since the last one is over. Two
 * names that share a key fail on author_profiles_public_name_key_unique.
 */
export function updateAuthorProfileStatement(options: UpdateAuthorProfileOptions) {
  const { db, userId, expectedVersion, bio, newName, changedBefore, now } = options;
  const waitIsOver = or(isNull(authorProfiles.publicNameChangedAt), lte(authorProfiles.publicNameChangedAt, changedBefore));
  return db
    .update(authorProfiles)
    .set({ ...(newName ? { ...newName, publicNameChangedAt: now } : {}), bio, version: sql`${authorProfiles.version} + 1`, updatedAt: now })
    .where(and(eq(authorProfiles.userId, userId), eq(authorProfiles.version, expectedVersion), newName ? waitIsOver : undefined));
}
