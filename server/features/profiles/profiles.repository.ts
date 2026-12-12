import { and, eq, sql } from "drizzle-orm";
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
