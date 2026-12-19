// Final exam rules shared by the app and the server (spec "Final exam", data-model "Defaults I picked": product-wide
// rules live in code, and each try copies the ones it used). The server decides every grade and every deadline; the
// app uses these for its labels only.

/** An exam try passes at 70% of its questions. Each question is all or nothing, as in lesson quizzes. */
export const EXAM_PASS_PERCENT = 70;

/** About one minute per question (agreed), counted on the server from the start time. */
export const EXAM_SECONDS_PER_QUESTION = 60;

/** Answers saved up to 30 seconds after the deadline still count, for slow networks (agreed Dec 11). */
export const EXAM_GRACE_SECONDS = 30;

/** Three tries, then a wait (agreed). */
export const EXAM_TRIES_PER_ROUND = 3;

/** The wait after every third failed try (agreed). */
export const EXAM_WAIT_HOURS = 24;

/**
 * Where a learner stands with the certificate of a course whose exam is off (M21, decision 0057), checked in this
 * order: issued; locked while visible lessons are left; needs_name until a certificate name is saved; verify_email
 * until the email is verified; ready for Get certificate (certificate.claim).
 */
export const CERTIFICATE_CLAIM_STATES = ["locked", "needs_name", "verify_email", "ready", "issued"] as const;

export type CertificateClaimState = (typeof CERTIFICATE_CLAIM_STATES)[number];
