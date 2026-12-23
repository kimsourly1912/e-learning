import type { SQL } from "drizzle-orm";
import type { Actor } from "#server/auth/actor";
import { requireUserId } from "#server/auth/actor";
import { auditEventStatement } from "#server/features/audit";
import { listPlayerCourses } from "#server/features/courses";
import { outboxMessageStatement } from "#server/features/outbox";
import { getPublicNames } from "#server/features/authors";
import { certificateNameFixStatement } from "#server/features/profiles";
import type { BatchStep } from "#server/utils/batch";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { isUniqueViolation } from "#server/utils/db-errors";
import { sharedError } from "#server/utils/errors";
import { sweepFiles } from "#server/utils/file-store";
import type { FileStore, StoredFileInfo } from "#server/utils/file-store";
import { newCertificateId } from "#server/utils/ids";
import { buildCertificatePdf } from "./certificate-pdf";
import type { CertificateFonts } from "./certificate-pdf";
import { certificateNotFoundError } from "./certificates.errors";
import { toFixNameResult, toMyCertificate, toVerifyView } from "./certificates.mappers";
import {
  findCertificateById,
  findCertificateOfCourse,
  findCertificateOfUser,
  fixNameStatement,
  insertCertificateStatement,
  listCertificatesOfCourses,
  listCertificatesOfUser,
  listExistingCertificateIds,
} from "./certificates.repository";
import { certificateIdFromCacheKey, issuedOnLabel, PDF_CACHE_PREFIX, pdfCacheKey, pdfFileName } from "./certificates.rules";

// Certificates. M10 issues them (exams feature); M11 adds the verify page's read, the PDF and the author's typo fix;
// M21 adds certificates of courses with the exam off (certificate.claim, also in the exams feature). A certificate is
// written once and never changes (agreed), except that fix. The caller of certificateIssueSteps (the exams feature)
// decides when the rules hold: signed in, verified email, every visible lesson done, and the exam passed when the
// course has one.

export interface CertificateIssueOptions {
  db: Db;
  /** From the session, never the client. */
  userId: string;
  courseId: string;
  /** The passed try; null for a course with the exam off and no passed try (M21). */
  examTryId: string | null;
  /** Copied from the learner's profile now; later profile edits don't change it. */
  fullName: string;
  /** Copied from the course now; later course edits don't change it. */
  courseTitle: string;
  now: number;
  /**
   * An SQL condition the insert must still meet when the batch runs, from the feature that owns it (M21: the course's
   * exam is still off). The step then expects one row, so the whole batch rolls back with a BatchGuardError if not.
   */
  onlyIf?: SQL;
}

/** The statement that issues the certificate, for the caller's own batch (the one that records the pass or claim). */
export function certificateIssueSteps(options: CertificateIssueOptions): BatchStep[] {
  const { db, onlyIf, ...values } = options;
  const statement = insertCertificateStatement({ db, id: newCertificateId(), onlyIf, ...values });
  return [onlyIf ? { statement, expectRows: 1 } : { statement }];
}

/** The learner's certificate id per course, for some courses (the signed-in summary, M21). */
export async function findMyCertificateIds(options: { db: Db; userId: string; courseIds: string[] }) {
  const rows = await listCertificatesOfCourses(options);
  return new Map(rows.map((row) => [row.courseId, row.id]));
}

/** The learner's certificate of a course, or null. */
export async function findMyCertificate(options: { db: Db; userId: string; courseId: string }) {
  return (await findCertificateOfCourse(options)) ?? null;
}

/** True when a batch failed because this learner already has the certificate (a double submit or a racing read). */
export function isCertificateAlreadyIssued(error: unknown) {
  return isUniqueViolation({ error, indexName: "certificates." });
}

/**
 * What anyone with the link sees (spec "Certificates"). 404 CERTIFICATE_NOT_FOUND for an unknown id, which also covers
 * a deleted account (its certificates cascade away). The course's id comes back only while the course is published,
 * for "Earn your own certificate" (owner's decision, Dec 12, 2026): an unpublished course page is a 404,
 * and so is one the admin took down, which the view says (M28).
 */
export async function verifyCertificate(options: { db: Db; id: string }) {
  const { db, id } = options;
  const row = await findCertificateById({ db, id });
  if (!row) throw certificateNotFoundError();
  const [course] = await listPlayerCourses({ db, ids: [row.courseId] });
  const names = await getPublicNames({ db, userIds: course ? [course.ownerId] : [] });
  return toVerifyView({
    row,
    courseId: course?.status === "published" ? course.id : null,
    courseTakenDown: course?.status === "taken_down",
    authorName: course ? (names.get(course.ownerId) ?? null) : null,
  });
}

/** The signed-in learner's certificates, newest first, for My learning. */
export async function listMyCertificates(options: { db: Db; actor: Actor }) {
  const { db, actor } = options;
  const userId = requireUserId(actor);
  const rows = await listCertificatesOfUser({ db, userId });
  return { certificates: rows.map(toMyCertificate) };
}

export interface DownloadCertificateOptions {
  db: Db;
  actor: Actor;
  files: FileStore;
  /** Loads the PDF fonts. Called only when the PDF has to be built. */
  loadFonts: () => Promise<CertificateFonts>;
  /** The public site's origin, for the QR code. */
  siteOrigin: string;
  id: string;
}

/**
 * The caller's own certificate as a PDF. The row is found by (id, session user id), so someone else's id gives the same
 * 404 as an unknown one. The PDF comes from the R2 cache (certificates/<id>.pdf); on a miss it is built from the row and
 * cached. A fix of the name that lands while it is being built leaves it uncached, so the cache never keeps the old name:
 * the version is read again after the put, and a changed version deletes what was just stored. The fix's own R2 delete
 * (outbox, after its commit) covers the other order, so every ordering ends with no stale PDF in R2.
 */
export async function downloadCertificate(options: DownloadCertificateOptions) {
  const { db, actor, files, loadFonts, siteOrigin, id } = options;
  const userId = requireUserId(actor);
  const row = await findCertificateOfUser({ db, userId, id });
  if (!row) throw certificateNotFoundError();

  const key = pdfCacheKey(row.id);
  const cached = await files.get(key);
  if (cached) return new File([cached], pdfFileName(row.id), { type: "application/pdf" });

  const bytes = await buildCertificatePdf({
    data: { certificateId: row.id, fullName: row.fullName, courseTitle: row.courseTitle, issuedOn: issuedOnLabel(row.issuedAt) },
    fonts: await loadFonts(),
    siteOrigin,
  });
  await files.put(key, bytes, "application/pdf");
  const latest = await findCertificateOfUser({ db, userId, id });
  if (!latest || latest.version !== row.version) await files.delete(key);
  return new File([new Uint8Array(bytes)], pdfFileName(row.id), { type: "application/pdf" });
}

export interface FixCertificateNameOptions {
  db: Db;
  /** The author, from the session. */
  actorId: string;
  requestId: string;
  now: number;
  /** Delivers the outbox messages the batch queued, once it has committed. */
  afterCommit: (outboxIds: string[]) => void;
  input: { certificateId: string; expectedVersion: number; fullName: string };
}

function versionConflict(currentVersion: number) {
  return sharedError({ code: "VERSION_CONFLICT", data: { currentVersion } });
}

/** The certificate, only when its course is the actor's (M27). Someone else's answers the same 404 as a missing one. */
async function findCertificateOfOwnCourse(options: { db: Db; actorId: string; id: string }) {
  const { db, actorId, id } = options;
  const row = await findCertificateById({ db, id });
  if (!row) throw certificateNotFoundError();
  const [course] = await listPlayerCourses({ db, ids: [row.courseId] });
  if (course?.ownerId !== actorId) throw certificateNotFoundError();
  return row;
}

/**
 * The typo fix by the course's owner, on request (spec "Certificates"). One batch: the certificate's new name and version (guarded by
 * expectedVersion), the learner's profile name when it still holds the old one (so the next certificate doesn't repeat
 * the typo; owner's decision, Dec 12, 2026), the R2 delete of the cached PDF through the outbox, and an audit event
 * (ids only, never a name). Other certificates of the learner stay as issued. The new name is already normalized and
 * checked by the contract's schema. The same name again changes nothing.
 */
export async function fixCertificateName(options: FixCertificateNameOptions) {
  const { db, actorId, requestId, now, afterCommit, input } = options;
  const { certificateId, expectedVersion, fullName } = input;
  const current = await findCertificateOfOwnCourse({ db, actorId, id: certificateId });
  if (current.version !== expectedVersion) throw versionConflict(current.version);
  if (current.fullName === fullName) return toFixNameResult(current);

  const cacheDelete = outboxMessageStatement({ db, message: { kind: "r2_delete", payload: { key: pdfCacheKey(current.id) } }, now });
  try {
    await runBatch({
      db,
      steps: [
        { statement: fixNameStatement({ db, id: current.id, expectedVersion, fullName, now }), expectRows: 1 },
        { statement: certificateNameFixStatement({ db, userId: current.userId, from: current.fullName, to: fullName, now }) },
        { statement: cacheDelete.statement },
        {
          statement: auditEventStatement({
            db,
            actorId,
            action: "certificate.fixName",
            targetType: "certificate",
            targetId: current.id,
            metadata: { expectedVersion },
            requestId,
            now,
          }),
        },
      ],
    });
  } catch (error) {
    if (!isBatchGuardError(error)) throw error;
    const latest = await findCertificateById({ db, id: certificateId });
    if (!latest) throw certificateNotFoundError();
    throw versionConflict(latest.version);
  }
  afterCommit([cacheDelete.id]);

  const saved = await findCertificateById({ db, id: certificateId });
  if (!saved) throw certificateNotFoundError();
  return toFixNameResult(saved);
}

/**
 * The R2 keys of the learner's cached PDFs, for account deletion (plan M13): the caller queues their deletes through
 * the outbox in its batch. A key with no cached file is harmless (an R2 delete of a missing key succeeds).
 */
export async function certificatePdfKeysOfUser(options: { db: Db; userId: string }) {
  const { db, userId } = options;
  const rows = await listCertificatesOfUser({ db, userId });
  return rows.map((row) => pdfCacheKey(row.id));
}

/**
 * The daily job's stale cache sweep (plan M13): deletes every cached PDF whose certificate no longer exists, for
 * example one a download wrote while its owner was deleting the account, or one whose outbox delete died. A cached PDF
 * of a live certificate is never stale: the typo fix deletes the old copy itself. Returns how many it deleted.
 */
export async function deleteStaleCertificatePdfs(options: { db: Db; files: FileStore }) {
  const { db, files } = options;
  async function pick(page: StoredFileInfo[]) {
    const named = page.flatMap((file) => {
      const id = certificateIdFromCacheKey(file.key);
      return id ? [{ key: file.key, id }] : [];
    });
    const existing = await listExistingCertificateIds({ db, ids: named.map((file) => file.id) });
    return named.filter((file) => !existing.has(file.id)).map((file) => file.key);
  }
  return sweepFiles({ files, prefix: PDF_CACHE_PREFIX, pick });
}
