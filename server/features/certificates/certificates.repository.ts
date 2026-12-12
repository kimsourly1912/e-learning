import { and, eq } from "drizzle-orm";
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
