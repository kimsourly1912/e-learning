import { and, desc, eq, sql } from "drizzle-orm";
import { certificates } from "#server/db/schema/certificates";
import type { Db } from "#server/utils/db";

// Reads run; writes return statements for the caller's one batch. Every learner query is scoped by the session's
// user id.

export interface CertificateValues {
  id: string;
  userId: string;
  courseId: string;
  examTryId: string;
  fullName: string;
  courseTitle: string;
  now: number;
}

/**
 * Inserts the certificate. The unique keys (one per learner and course, one per try) make a second issue fail, so a
 * double submit or two racing reads roll their whole batch back; the three-column key ties the try to this learner
 * and course; the checks refuse a name the certificate font can't draw.
 */
export function insertCertificateStatement(options: CertificateValues & { db: Db }) {
  const { db, now, ...values } = options;
  return db.insert(certificates).values({ ...values, issuedAt: now });
}

/** The learner's certificate for one course, or undefined. */
export function findCertificateOfCourse(options: { db: Db; userId: string; courseId: string }) {
  const { db, userId, courseId } = options;
  return db
    .select({ id: certificates.id, fullName: certificates.fullName, courseTitle: certificates.courseTitle, issuedAt: certificates.issuedAt })
    .from(certificates)
    .where(and(eq(certificates.userId, userId), eq(certificates.courseId, courseId)))
    .get();
}

const certificateColumns = {
  id: certificates.id,
  userId: certificates.userId,
  courseId: certificates.courseId,
  fullName: certificates.fullName,
  courseTitle: certificates.courseTitle,
  issuedAt: certificates.issuedAt,
  nameCorrectedAt: certificates.nameCorrectedAt,
  version: certificates.version,
};

/** One certificate by id, for anyone holding the link (the verify page) and for the author's fix. */
export function findCertificateById(options: { db: Db; id: string }) {
  const { db, id } = options;
  return db.select(certificateColumns).from(certificates).where(eq(certificates.id, id)).get();
}

/** One certificate of this learner. The learner id is part of the query, so another learner's id finds nothing. */
export function findCertificateOfUser(options: { db: Db; userId: string; id: string }) {
  const { db, userId, id } = options;
  return db
    .select(certificateColumns)
    .from(certificates)
    .where(and(eq(certificates.id, id), eq(certificates.userId, userId)))
    .get();
}

/** The learner's certificates, newest first (certificates_mine_idx). */
export function listCertificatesOfUser(options: { db: Db; userId: string }) {
  const { db, userId } = options;
  return db
    .select({ id: certificates.id, fullName: certificates.fullName, courseTitle: certificates.courseTitle, issuedAt: certificates.issuedAt })
    .from(certificates)
    .where(eq(certificates.userId, userId))
    .orderBy(desc(certificates.issuedAt))
    .all();
}

export interface FixNameValues {
  db: Db;
  id: string;
  expectedVersion: number;
  fullName: string;
  now: number;
}

/** The author's typo fix: changes the row only if the version still matches (zero rows: someone fixed it first). */
export function fixNameStatement(options: FixNameValues) {
  const { db, id, expectedVersion, fullName, now } = options;
  return db
    .update(certificates)
    .set({ fullName, nameCorrectedAt: now, version: expectedVersion + 1 })
    .where(and(eq(certificates.id, id), eq(certificates.version, expectedVersion)));
}

/**
 * A condition for another feature's update: true while this learner has no certificate. The profiles feature adds it
 * to the statement that saves a certificate name, so the lock holds even when a certificate is issued between its
 * check and its write (owner's decision, Dec 12, 2026).
 */
export function hasNoCertificate(userId: string) {
  return sql`not exists (select 1 from ${certificates} where ${certificates.userId} = ${userId})`;
}
