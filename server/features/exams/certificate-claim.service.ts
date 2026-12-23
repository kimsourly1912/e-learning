import type { CertificateClaimState } from "#shared/exams";
import type { CertificateClaimInput, MyCertificate } from "#shared/contracts/certificate";
import type { Actor } from "#server/auth/actor";
import { ownsCourse, requireUserId } from "#server/auth/actor";
import { certificateIssueSteps, findMyCertificate, findMyCertificateIds, isCertificateAlreadyIssued } from "#server/features/certificates";
import { courseExamOffCondition, courseNotFoundError, findPlayerCourse } from "#server/features/courses";
import { pointAwardSteps } from "#server/features/points";
import { findMyCertificateName, getCertificateName } from "#server/features/profiles";
import { courseCompletionSteps, getCourseStanding } from "#server/features/progress";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { sharedError } from "#server/utils/errors";
import {
  certificateEmailNotVerifiedError,
  certificateLessonsLeftError,
  certificateNameRequiredError,
  certificateNeedsExamError,
} from "./exams.errors";
import { listMyTries } from "./exams.repository";
import { certificateClaimState, lessonsDoneForCertificate } from "./exams.rules";

// The certificate of a course with the exam off (M21, decision 0057): the learner finishes every visible lesson and
// presses Get certificate. It lives beside the exam because both finish a course the same way, in one batch: the
// course's finish, the certificate (certificates feature, certificateIssueSteps) and the 100 course points with the
// course badges (points feature). The certificates feature never imports this one.

export interface ClaimCertificateOptions {
  db: Db;
  /** The session's actor. The policy already refused visitors. */
  actor: Actor;
  input: CertificateClaimInput;
  now: number;
}

function toClaimed(row: { id: string; fullName: string; courseTitle: string; issuedAt: number }): MyCertificate {
  return { id: row.id, fullName: row.fullName, courseTitle: row.courseTitle, issuedAt: row.issuedAt };
}

/** The certificate the learner already holds for the course, or a 409 that says why the claim failed. */
async function existingOrConflict(options: { db: Db; userId: string; courseId: string }) {
  const { db, userId, courseId } = options;
  const certificate = await findMyCertificate({ db, userId, courseId });
  if (certificate) return toClaimed(certificate);
  const course = await findPlayerCourse({ db, id: courseId });
  if (course?.status === "taken_down") throw courseNotFoundError();
  if (course?.examEnabled) throw certificateNeedsExamError();
  throw sharedError({ code: "INVALID_STATE" });
}

/**
 * Issues the certificate of a course with the exam off. Checks, in order: the learner may study the course (published,
 * or unpublished and started; else 404 COURSE_NOT_FOUND) and doesn't own it (403 FORBIDDEN, M27), a certificate already held (returned as it is, so a double
 * press or a second tab is not an error), the exam is off (409 CERTIFICATE_NEEDS_EXAM), every visible lesson done
 * (409 CERTIFICATE_LESSONS_LEFT), a certificate name (409 CERTIFICATE_NAME_REQUIRED) and a verified email (403
 * EMAIL_NOT_VERIFIED). A passed try of the course from when its exam was on is linked to the certificate.
 *
 * One batch: the course's finish (keeps an earlier one), the certificate, guarded in SQL on the exam still being off,
 * and course_done points with the streak day (a learning action today). If the author turns the exam on in between,
 * the guard rolls everything back (409 CERTIFICATE_NEEDS_EXAM), and the same if the admin takes the course down (404, M28); if a second claim won, its certificate is returned.
 */
export async function claimCertificate(options: ClaimCertificateOptions): Promise<MyCertificate> {
  const { db, actor, input, now } = options;
  const userId = requireUserId(actor);
  const course = await findPlayerCourse({ db, id: input.courseId });
  if (!course) throw courseNotFoundError();
  if (ownsCourse({ actor, ownerId: course.ownerId })) throw sharedError({ code: "FORBIDDEN" });
  const standing = await getCourseStanding({ db, userId, course });
  if (!standing.mayStudy) throw courseNotFoundError();
  const held = await findMyCertificate({ db, userId, courseId: course.id });
  if (held) return toClaimed(held);
  if (course.examEnabled) throw certificateNeedsExamError();

  const fullName = await getCertificateName({ db, userId, now });
  const state = certificateClaimState({
    issued: false,
    lessonsDone: lessonsDoneForCertificate(standing),
    hasName: fullName !== null,
    emailVerified: actor.kind === "user" && actor.emailVerified,
  });
  if (state === "locked") throw certificateLessonsLeftError(standing.lessonsLeft);
  if (state === "needs_name" || fullName === null) throw certificateNameRequiredError();
  if (state === "verify_email") throw certificateEmailNotVerifiedError();

  const passedTry = (await listMyTries({ db, userId, courseId: course.id })).find((row) => row.status === "passed");
  try {
    await runBatch({
      db,
      steps: [
        ...courseCompletionSteps({ db, userId, courseId: course.id, now }),
        ...certificateIssueSteps({
          db,
          userId,
          courseId: course.id,
          examTryId: passedTry?.id ?? null,
          fullName,
          courseTitle: course.title,
          now,
          onlyIf: courseExamOffCondition({ courseId: course.id }),
        }),
        ...pointAwardSteps({ db, actor, courseOwnerId: course.ownerId, reason: "course_done", itemKey: course.id, now }),
      ],
    });
  } catch (error) {
    if (isBatchGuardError(error) || isCertificateAlreadyIssued(error)) return existingOrConflict({ db, userId, courseId: course.id });
    throw error;
  }
  const issued = await findMyCertificate({ db, userId, courseId: course.id });
  if (!issued) throw new Error("a claimed certificate is missing after its batch");
  return toClaimed(issued);
}

export interface CertificateStatesOptions {
  db: Db;
  /** From the session actor, never from the client. */
  userId: string;
  emailVerified: boolean;
  /** Courses with the exam off that the learner may study, with whether the lesson part of the rule holds. */
  courses: readonly { id: string; lessonsDone: boolean }[];
}

/**
 * The certificate state of courses with the exam off, for the signed-in summary (M21), by the same rule as the claim.
 * Read only: it never makes a profile or a certificate.
 */
export async function getCertificateStates(options: CertificateStatesOptions) {
  const { db, userId, emailVerified, courses } = options;
  const states = new Map<string, { state: CertificateClaimState; certificateId: string | null }>();
  if (courses.length === 0) return states;
  const [certificateIds, name] = await Promise.all([
    findMyCertificateIds({ db, userId, courseIds: courses.map((course) => course.id) }),
    findMyCertificateName({ db, userId }),
  ]);
  for (const course of courses) {
    const certificateId = certificateIds.get(course.id) ?? null;
    const state = certificateClaimState({ issued: certificateId !== null, lessonsDone: course.lessonsDone, hasName: name !== null, emailVerified });
    states.set(course.id, { state, certificateId });
  }
  return states;
}
