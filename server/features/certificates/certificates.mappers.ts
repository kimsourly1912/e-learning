import type { CertificateFixNameResult, CertificateVerifyView, MyCertificate } from "#shared/contracts/certificate";

// What leaves the server. The verify view is public, so it holds only what the spec lists (course, name, date, status,
// and since M21 how it was earned): never the learner's id or the exam try's id.

interface VerifyRow {
  examTryId: string | null;
  fullName: string;
  courseTitle: string;
  issuedAt: number;
}

export interface ToVerifyViewOptions {
  row: VerifyRow;
  /** The course's id while it is published, else null (the course page link). */
  courseId: string | null;
  courseTakenDown: boolean;
  /** The course owner's public name, or null. */
  authorName: string | null;
}

export function toVerifyView(options: ToVerifyViewOptions): CertificateVerifyView {
  const { row, courseId, courseTakenDown, authorName } = options;
  return {
    status: "valid",
    fullName: row.fullName,
    authorName,
    courseTitle: row.courseTitle,
    issuedAt: row.issuedAt,
    earnedBy: row.examTryId === null ? "lessons" : "exam",
    courseId,
    courseTakenDown,
  };
}

export function toMyCertificate(row: { id: string; fullName: string; courseTitle: string; issuedAt: number }): MyCertificate {
  return { id: row.id, fullName: row.fullName, courseTitle: row.courseTitle, issuedAt: row.issuedAt };
}

export function toFixNameResult(row: { id: string; fullName: string; nameCorrectedAt: number | null; version: number }): CertificateFixNameResult {
  return { id: row.id, fullName: row.fullName, nameCorrectedAt: row.nameCorrectedAt, version: row.version };
}
