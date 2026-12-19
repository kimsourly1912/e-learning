import type { CertificateFixNameResult, CertificateVerifyView, MyCertificate } from "#shared/contracts/certificate";

// What leaves the server. The verify view is public, so it holds only what the spec lists (course, name, date, status):
// never the learner's id, the course id or the exam try.

interface VerifyRow {
  fullName: string;
  courseTitle: string;
  issuedAt: number;
}

export interface ToVerifyViewOptions {
  row: VerifyRow;
  /** The course's id while it is published, else null (the course page link). */
  courseId: string | null;
}

export function toVerifyView(options: ToVerifyViewOptions): CertificateVerifyView {
  const { row, courseId } = options;
  return { status: "valid", fullName: row.fullName, courseTitle: row.courseTitle, issuedAt: row.issuedAt, courseId };
}

export function toMyCertificate(row: { id: string; fullName: string; courseTitle: string; issuedAt: number }): MyCertificate {
  return { id: row.id, fullName: row.fullName, courseTitle: row.courseTitle, issuedAt: row.issuedAt };
}

export function toFixNameResult(row: { id: string; fullName: string; nameCorrectedAt: number | null; version: number }): CertificateFixNameResult {
  return { id: row.id, fullName: row.fullName, nameCorrectedAt: row.nameCorrectedAt, version: row.version };
}
