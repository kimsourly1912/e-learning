import { and, eq, inArray, not, sql } from "drizzle-orm";
import { isSuspendedSql } from "#server/auth/account-rows";
import { profiles } from "#server/db/schema/profiles";
import type { Db } from "#server/utils/db";

// Reads run; writes return statements for runBatch. Every query is scoped by the session's user id.

export type ProfileRow = typeof profiles.$inferSelect;

export interface UserIdOptions {
  db: Db;
  userId: string;
}

export function findProfile(options: UserIdOptions) {
  const { db, userId } = options;
  return db.select().from(profiles).where(eq(profiles.userId, userId)).get();
}

export interface InsertProfileOptions {
  db: Db;
  userId: string;
  nickname: string;
  avatarId: string;
  now: number;
}

/**
 * Inserts the starting profile. Changes zero rows if the user already has one or the nickname is
 * taken; the service guards for one row and re-reads to tell which.
 */
export function insertProfileStatement(options: InsertProfileOptions) {
  const { db, userId, nickname, avatarId, now } = options;
  return db
    .insert(profiles)
    .values({ userId, nickname, avatarId, createdAt: now, updatedAt: now })
    .onConflictDoNothing();
}

export interface ProfileChanges {
  nickname?: string;
  nicknameChangedAt?: number;
  avatarId?: string;
  hideFromLeaderboard?: boolean;
  certificateName?: string;
}

export interface UpdateProfileOptions {
  db: Db;
  userId: string;
  expectedVersion: number;
  changes: ProfileChanges;
  now: number;
}

/** Changes one row only if the version still matches; zero rows means someone saved first. */
export function updateProfileStatement(options: UpdateProfileOptions) {
  const { db, userId, expectedVersion, changes, now } = options;
  return db
    .update(profiles)
    .set({ ...changes, version: expectedVersion + 1, updatedAt: now })
    .where(and(eq(profiles.userId, userId), eq(profiles.version, expectedVersion)));
}

export interface FixCertificateNameOptions {
  db: Db;
  userId: string;
  /** The name the author is replacing. */
  from: string;
  to: string;
  now: number;
}

/**
 * The author's typo fix reaching the profile: sets the name only while it still equals the old one, so a name the
 * learner already has right is never overwritten. Changes zero rows when it differs, which is fine. It must come
 * after the certificate's own update in the batch: the profiles_certificate_name_locked trigger lets a profile take
 * the name of a corrected certificate.
 */
export function fixCertificateNameStatement(options: FixCertificateNameOptions) {
  const { db, userId, from, to, now } = options;
  return db
    .update(profiles)
    .set({ certificateName: to, version: sql`${profiles.version} + 1`, updatedAt: now })
    .where(and(eq(profiles.userId, userId), eq(profiles.certificateName, from)));
}

/**
 * The ids of learners who may appear on the leaderboard: a profile, not hidden, not suspended (M28). A subquery for
 * the points feature's board reads (they never import this table), so hiding takes effect on the next read (spec: at once).
 */
export function visibleLearnerIdsQuery(options: { db: Db }) {
  const { db } = options;
  return db.select({ userId: profiles.userId }).from(profiles).where(and(eq(profiles.hideFromLeaderboard, false), not(isSuspendedSql(profiles.userId))));
}

/** Ids of learners whose nickname contains this text, as a subquery for the admin's account search. */
export function nicknameLikeQuery(options: { db: Db; search: string }) {
  const { db, search } = options;
  return db.select({ userId: profiles.userId }).from(profiles).where(sql`instr(lower(${profiles.nickname}), lower(${search})) > 0`);
}

/** Nickname and avatar of these learners, for a board's rows. */
export function listProfilesByIds(options: { db: Db; userIds: readonly string[] }) {
  const { db, userIds } = options;
  if (userIds.length === 0) return Promise.resolve([]);
  return db
    .select({ userId: profiles.userId, nickname: profiles.nickname, avatarId: profiles.avatarId, hideFromLeaderboard: profiles.hideFromLeaderboard })
    .from(profiles)
    .where(inArray(profiles.userId, [...userIds]))
    .all();
}

/** The learner holding this nickname, compared like the unique index (lower case), or undefined. */
export function findProfileByNickname(options: { db: Db; nickname: string }) {
  const { db, nickname } = options;
  return db
    .select({ userId: profiles.userId, nickname: profiles.nickname })
    .from(profiles)
    .where(eq(sql`lower(${profiles.nickname})`, nickname.toLowerCase()))
    .get();
}

export interface ResetNicknameOptions {
  db: Db;
  userId: string;
  /** The nickname as reported. The reset changes nothing if the learner has changed it since. */
  from: string;
  /** A new starting nickname. */
  to: string;
  now: number;
}

/**
 * The author's reset of a reported nickname to a starting one: only while the learner still holds the reported
 * nickname (exactly). nickname_changed_at goes back to null, so the learner may pick a new one at once (owner's
 * decision, Dec 12, 2026). The version moves, so a settings form open on the old nickname gets 409.
 */
export function resetNicknameStatement(options: ResetNicknameOptions) {
  const { db, userId, from, to, now } = options;
  return db
    .update(profiles)
    .set({ nickname: to, nicknameChangedAt: null, version: sql`${profiles.version} + 1`, updatedAt: now })
    .where(and(eq(profiles.userId, userId), eq(profiles.nickname, from)));
}
