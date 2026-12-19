import type { ExamStatus } from "#shared/contracts/exam";
import { EXAM_GRACE_SECONDS, EXAM_SECONDS_PER_QUESTION, EXAM_TRIES_PER_ROUND, EXAM_WAIT_HOURS } from "#shared/exams";
import type { CertificateClaimState } from "#shared/exams";

// Pure rules for final exam tries (spec "Final exam", "Final exam tries"). Tested without a database. Every time is
// the server's (UTC milliseconds); the browser's clock is never used.

const SECOND_MS = 1000;
export const GRACE_MS = EXAM_GRACE_SECONDS * SECOND_MS;
export const WAIT_MS = EXAM_WAIT_HOURS * 60 * 60 * SECOND_MS;

/** The deadline set when a try starts: about one minute per question (agreed). */
export function examDeadline(options: { startedAt: number; questionCount: number }) {
  const { startedAt, questionCount } = options;
  return startedAt + questionCount * EXAM_SECONDS_PER_QUESTION * SECOND_MS;
}

/** Whether an answer or a submit still counts: up to 30 seconds after the deadline, for slow networks (agreed). */
export function acceptsAnswers(options: { deadlineAt: number; now: number }) {
  const { deadlineAt, now } = options;
  return now <= deadlineAt + GRACE_MS;
}

export interface ClosedTry {
  tryNumber: number;
  /** When it closed. */
  closedAt: number;
}

export interface NextTry {
  tryNumber: number;
  /** Set when the next try must wait: the time it may start. */
  retryAt: number | null;
  /** Tries left before the next wait, counting the next one (0 while waiting). */
  triesLeftBeforeWait: number;
}

/**
 * The next try, worked out from the closed (failed) ones, not stored (data-model "exam_tries"): tries 1 to 3 run
 * freely, try 4 starts only 24 hours after try 3 closed, tries 5 and 6 run freely, try 7 waits for 24 hours after
 * try 6, and so on (agreed: 3 tries, then a 24-hour wait).
 */
export function nextTry(options: { closedTries: readonly ClosedTry[]; now: number }): NextTry {
  const { closedTries, now } = options;
  const last = closedTries.reduce<ClosedTry | null>((latest, row) => (latest === null || row.tryNumber > latest.tryNumber ? row : latest), null);
  const tryNumber = (last?.tryNumber ?? 0) + 1;
  const usedInRound = (tryNumber - 1) % EXAM_TRIES_PER_ROUND;
  const roundStart = tryNumber > 1 && usedInRound === 0;
  const retryAt = roundStart && last !== null && now < last.closedAt + WAIT_MS ? last.closedAt + WAIT_MS : null;
  return { tryNumber, retryAt, triesLeftBeforeWait: retryAt === null ? EXAM_TRIES_PER_ROUND - usedInRound : 0 };
}

/** The learner's exam state on the exam page and in the signed-in summary ("preview" is the author's, not a learner's). */
export type LearnerExamStatus = Exclude<ExamStatus, "preview">;

export interface StatusTry {
  status: "open" | "passed" | "failed";
  tryNumber: number;
  closedAt: number | null;
  deadlineAt: number;
}

/**
 * The exam state from the learner's tries: passed, else an open try, else locked while lessons are left, else waiting
 * during the 24-hour wait, else ready. An open try past its deadline still reads "open" here: the exam page closes and
 * grades it on its next read.
 */
export function examStatus(options: { tries: readonly StatusTry[]; examUnlocked: boolean; now: number }): LearnerExamStatus {
  const { tries, examUnlocked, now } = options;
  if (tries.some((row) => row.status === "passed")) return "passed";
  if (tries.some((row) => row.status === "open")) return "open";
  if (!examUnlocked) return "locked";
  const closedTries = tries.map((row) => ({ tryNumber: row.tryNumber, closedAt: row.closedAt ?? row.deadlineAt }));
  return nextTry({ closedTries, now }).retryAt === null ? "ready" : "waiting";
}

export interface SectionScore {
  sectionId: string;
  correct: number;
  total: number;
}

/** Right answers and questions per section, in the order the sections first appear in the try. */
export function sectionScores(questions: readonly { sectionId: string; correct: boolean }[]): SectionScore[] {
  const bySection = new Map<string, SectionScore>();
  for (const { sectionId, correct } of questions) {
    const score = bySection.get(sectionId) ?? { sectionId, correct: 0, total: 0 };
    score.total += 1;
    if (correct) score.correct += 1;
    bySection.set(sectionId, score);
  }
  return [...bySection.values()];
}

export type CertificatePlan = "issue" | "verify_email" | "finish_lessons";

/**
 * Whether a passed try's certificate can be issued now (spec "Certificates": signed in, verified email, every lesson
 * done and the exam passed). Otherwise what it waits for: the learner keeps the pass, and the certificate is issued on
 * their next exam page read once the rule holds.
 */
export function certificatePlan(options: { emailVerified: boolean; lessonsDone: boolean }): CertificatePlan {
  const { emailVerified, lessonsDone } = options;
  if (!emailVerified) return "verify_email";
  if (!lessonsDone) return "finish_lessons";
  return "issue";
}

/**
 * Whether the lesson part of the certificate rule holds: the course was finished earlier with every lesson done (at a
 * pass, or a claim), or every visible lesson is done now. A lesson the author adds after that finish is never required
 * (spec: new lessons count for learners in progress only).
 */
export function lessonsDoneForCertificate(options: { completedAt: number | null; examUnlocked: boolean }) {
  const { completedAt, examUnlocked } = options;
  return completedAt !== null || examUnlocked;
}

export interface ClaimFacts {
  issued: boolean;
  lessonsDone: boolean;
  hasName: boolean;
  emailVerified: boolean;
}

/**
 * The certificate state of a course with the exam off (M21; order in CERTIFICATE_CLAIM_STATES). The claim refuses
 * every state but "ready" (and answers "issued" with the certificate it already has).
 */
export function certificateClaimState(facts: ClaimFacts): CertificateClaimState {
  if (facts.issued) return "issued";
  if (!facts.lessonsDone) return "locked";
  if (!facts.hasName) return "needs_name";
  if (!facts.emailVerified) return "verify_email";
  return "ready";
}
