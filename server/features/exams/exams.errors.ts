import { appError, sharedError } from "#server/utils/errors";

// Final exam error codes. A missing course, or one the learner may not open, reuses the courses feature's
// COURSE_NOT_FOUND. The exam page shows a message for each.

/** Visible lessons are left (or the course has none yet): the exam opens after all of them (spec "Final exam"). */
export function examLockedError(lessonsLeft: number) {
  return appError({
    code: "EXAM_LOCKED",
    status: 409,
    message: "Finish every lesson to open the final exam",
    data: { lessonsLeft },
  });
}

/** The learner has no certificate name yet; the exam page asks for it before the first try (plan M10). */
export function certificateNameRequiredError() {
  return appError({
    code: "CERTIFICATE_NAME_REQUIRED",
    status: 409,
    message: "Enter your full name for the certificate first",
  });
}

/** Three failed tries: the next one may start at `retryAt` (agreed: 3 tries, then a 24-hour wait). */
export function examWaitError(retryAt: number) {
  return appError({
    code: "EXAM_WAIT",
    status: 409,
    message: "You can try the exam again after the wait",
    data: { retryAt },
  });
}

/** No retake after a pass (agreed). */
export function examAlreadyPassedError() {
  return appError({ code: "EXAM_ALREADY_PASSED", status: 409, message: "You already passed this exam" });
}

/** The pool holds fewer questions than a try needs. Publishing and the pool guards keep this from a live course. */
export function examNotReadyError() {
  return appError({ code: "EXAM_NOT_READY", status: 409, message: "This exam isn't ready yet" });
}

/** The try is closed, or its time and the 30-second grace ran out: the answer was not saved. */
export function examTryClosedError() {
  return appError({ code: "EXAM_TRY_CLOSED", status: 409, message: "This exam try is closed" });
}

/** No such try for this learner and course (another learner's try reads the same). */
export function examTryNotFoundError() {
  return appError({ code: "EXAM_TRY_NOT_FOUND", status: 404, message: "Exam try not found" });
}

/** The author's preview shows the exam page but takes no tries (nothing is saved in the preview, owner's rule). */
export function examPreviewError() {
  return appError({ code: "EXAM_PREVIEW", status: 403, message: "The author's preview can't take the exam" });
}

/**
 * The course's exam is off (M21): its certificate comes from finishing every lesson (certificate.claim). 404, like a
 * missing page: the exam page, start, save and submit all answer it.
 */
export function courseHasNoExamError() {
  return appError({ code: "COURSE_HAS_NO_EXAM", status: 404, message: "This course has no final exam" });
}

/** certificate.claim on a course with the exam on: its certificate needs the pass (owner, Dec 19). */
export function certificateNeedsExamError() {
  return appError({ code: "CERTIFICATE_NEEDS_EXAM", status: 409, message: "Pass the final exam to get this certificate" });
}

/** certificate.claim with visible lessons left. */
export function certificateLessonsLeftError(lessonsLeft: number) {
  return appError({
    code: "CERTIFICATE_LESSONS_LEFT",
    status: 409,
    message: "Finish every lesson to get the certificate",
    data: { lessonsLeft },
  });
}

/** certificate.claim before the email is verified (spec "Certificates": a verified email). */
export function certificateEmailNotVerifiedError() {
  return sharedError({ code: "EMAIL_NOT_VERIFIED", message: "Verify your email to get the certificate" });
}
