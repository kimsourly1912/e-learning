import { and, desc, eq, getTableColumns, inArray, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { certificates } from "#server/db/schema/certificates";
import type { Db } from "#server/utils/db";

// Reads run; writes return statements for the caller's one batch. Every learner query is scoped by the session's
// user id.

export interface CertificateValues {
  id: string;
  userId: string;
  courseId: string;
  /** The passed try, or null for a certificate of a course with the exam off (M21). */
  examTryId: string | null;
  fullName: string;
  courseTitle: string;
  now: number;
}

/**
 * Inserts the certificate. The unique keys (one per learner and course, one per try) make a second issue fail, so a
 * double submit or two racing reads roll their whole batch back; the three-column key ties the try to this learner
 * and course; the checks refuse a name the certificate font can't draw.
 *
 * With `onlyIf`, the row is inserted only while that SQL condition holds (an insert ... select ... where), so the
 * caller's guard can count it: zero rows means the condition stopped holding after the caller's checks (M21: the
 * author turned the exam on during a claim). Drizzle lists the table's columns in its `insert into`, so the select
 * list is built from the same columns, each value looked up by its column name: a column added to the table later is
 * a type error here until it gets a value, and can never shift the others.
 */
export function insertCertificateStatement(options: CertificateValues & { db: Db; onlyIf?: SQL }) {
  const { db, now, onlyIf, id, userId, courseId, examTryId, fullName, courseTitle } = options;
  if (!onlyIf) return db.insert(certificates).values({ id, userId, courseId, examTryId, fullName, courseTitle, issuedAt: now });
  const row: Record<keyof typeof certificates.$inferSelect, string | number | null> = {
    id,
    userId,
    courseId,
    examTryId,
    fullName,
    courseTitle,
    issuedAt: now,
    nameCorrectedAt: null,
    version: 1,
  };
  const values = Object.keys(getTableColumns(certificates)).map((name) => sql`${row[name as keyof typeof row]}`);
  return db.insert(certificates).select(sql`select ${sql.join(values, sql`, `)} where ${onlyIf}`);
}

/** The learner's certificate ids in some courses, by course id (the signed-in summary, M21). Under 100 ids per call. */
export async function listCertificatesOfCourses(options: { db: Db; userId: string; courseIds: string[] }) {
  const { db, userId, courseIds } = options;
  if (courseIds.length === 0) return [];
  return db
    .select({ id: certificates.id, courseId: certificates.courseId })
    .from(certificates)
    .where(and(eq(certificates.userId, userId), inArray(certificates.courseId, courseIds)))
    .all();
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
  examTryId: certificates.examTryId,
  fullName: certificates.fullName,
  courseTitle: certificates.courseTitle,
  issuedAt: certificates.issuedAt,
  nameCorrectedAt: certificates.nameCorrectedAt,
  version: certificates.version,
};

/** One certificate by id, for anyone holding the link (the verify page) and for the admin's fix. */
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

/** Which of these certificate ids still have a row (the daily job's stale PDF cache check). */
export async function listExistingCertificateIds(options: { db: Db; ids: string[] }) {
  const { db, ids } = options;
  if (ids.length === 0) return new Set<string>();
  const rows = await db.select({ id: certificates.id }).from(certificates).where(inArray(certificates.id, ids)).all();
  return new Set(rows.map((row) => row.id));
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

/** The admin's typo fix: changes the row only if the version still matches (zero rows: someone fixed it first). */
export function fixNameStatement(options: FixNameValues) {
  const { db, id, expectedVersion, fullName, now } = options;
  return db
    .update(certificates)
    .set({ fullName, nameCorrectedAt: now, version: expectedVersion + 1 })
    .where(and(eq(certificates.id, id), eq(certificates.version, expectedVersion)));
}

export function countCertificateRows(db: Db) {
  return db.$count(certificates);
}
