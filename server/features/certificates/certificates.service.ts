import type { BatchStep } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { isUniqueViolation } from "#server/utils/db-errors";
import { newCertificateId } from "#server/utils/ids";
import { findCertificateOfCourse, insertCertificateStatement } from "./certificates.repository";

// Certificates (plan M10 issues them; M11 adds the verify page, the PDF and the name fix). A certificate is written
// once and never changes (agreed), except the author's typo fix in M11. The caller (the exams feature) decides when
// the rules hold: signed in, verified email, every visible lesson done and the exam passed.

export interface CertificateIssueOptions {
  db: Db;
  /** From the session, never the client. */
  userId: string;
  courseId: string;
  /** The passed try. */
  examTryId: string;
  /** Copied from the learner's profile now; later profile edits don't change it. */
  fullName: string;
  /** Copied from the course now; later course edits don't change it. */
  courseTitle: string;
  now: number;
}

/** The statement that issues the certificate, for the caller's own batch (the one that records the pass). */
export function certificateIssueSteps(options: CertificateIssueOptions): BatchStep[] {
  const { db, ...values } = options;
  return [{ statement: insertCertificateStatement({ db, id: newCertificateId(), ...values }) }];
}

/** The learner's certificate of a course, or null. */
export async function findMyCertificate(options: { db: Db; userId: string; courseId: string }) {
  return (await findCertificateOfCourse(options)) ?? null;
}

/** True when a batch failed because this learner already has the certificate (a double submit or a racing read). */
export function isCertificateAlreadyIssued(error: unknown) {
  return isUniqueViolation(error, "certificates.");
}
