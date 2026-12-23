import type { ExamSaveAnswerInput, ExamSubmitInput, ExamView } from "#shared/contracts/exam";
import { EXAM_PASS_PERCENT, EXAM_SECONDS_PER_QUESTION } from "#shared/exams";
import type { Actor } from "#server/auth/actor";
import { ownsCourse, requireUserId } from "#server/auth/actor";
import { certificateIssueSteps, findMyCertificate, isCertificateAlreadyIssued } from "#server/features/certificates";
import {
  courseExamOnCondition,
  courseNotFoundError,
  drawExamQuestions,
  findPlayerCourse,
  gradeCopiedAnswers,
  listPlayerCourses,
  listSectionTitles,
  quizScore,
} from "#server/features/courses";
import type { PlayerCourse } from "#server/features/courses";
import { pointAwardSteps } from "#server/features/points";
import { getCertificateName } from "#server/features/profiles";
import { courseCompletionSteps, courseLessonsDone, getCourseStanding } from "#server/features/progress";
import type { CourseStanding } from "#server/features/progress";
import type { BatchStep } from "#server/utils/batch";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { isUniqueViolation } from "#server/utils/db-errors";
import { newId } from "#server/utils/ids";
import { insertTryQuestionsStatements, listTryAnswerKeys } from "./exam-keys.repository";
import {
  certificateNameRequiredError,
  courseHasNoExamError,
  examAlreadyPassedError,
  examLockedError,
  examNotReadyError,
  examPreviewError,
  examTryClosedError,
  examTryNotFoundError,
  examWaitError,
} from "./exams.errors";
import { toExamQuestion, toExamTryResult, parseSectionScores } from "./exams.mappers";
import {
  closeTryStatement,
  findMyTry,
  insertTryStatement,
  listExpiredOpenTries,
  listMyTries,
  listPassedTriesOfUser,
  listTryQuestionsForLearner,
  markCorrectStatement,
  saveAnswerStatement,
} from "./exams.repository";
import type { ExamTryRow } from "./exams.repository";
import {
  acceptsAnswers,
  certificatePlan,
  examDeadline,
  examStatus,
  GRACE_MS,
  lessonsDoneForCertificate,
  nextTry,
  sectionScores,
} from "./exams.rules";

// The final exam (plan M10). The user id always comes from the session actor. A try copies its questions and keys at
// the start (courses feature, drawExamQuestions) and is graded from those copies, so an edit mid-try changes nothing.
// Time is the server's: the deadline is set at the start, answers count until deadline + 30 s, and a try whose time
// ran out is closed by the next read of it (here) or by the 5-minute sweep (closeExpiredTries).
//
// A pass, in one batch: the try closed as passed, the course finished, the certificate and 100 points with the
// course badges (pointAwardSteps). When the certificate's rule doesn't hold yet at that moment (the email isn't
// verified, or the author added a lesson during the try), or the sweep closed the try (it has no session), the pass
// is kept and the certificate is issued by the learner's next exam page read once the rule holds (decision 0028).
// A pass with every visible lesson done finishes the course in the closing batch even then, so a lesson the author
// adds after the pass is never required for its certificate (spec: new lessons count for learners in progress only).
//
// The exam switch (M21, decision 0057): with a course's exam off, the exam page, start, save and submit answer 404
// COURSE_HAS_NO_EXAM, and the certificate comes from certificate.claim (certificate-claim.service.ts). A try left open
// when the author turned the exam off is closed by the sweep and finishes nothing. A learner who already holds the
// certificate (claimed while the exam was off) gets nothing new from a later pass.

interface LearnerExam {
  course: PlayerCourse;
  userId: string;
  standing: CourseStanding;
}

type ExamAccess = { preview: true; course: PlayerCourse } | ({ preview: false } & LearnerExam);

/**
 * The course of an exam page and who opens it: the course's owner previews it (M27); a learner needs one they may study
 * (published, or unpublished and started). Anything else is 404 COURSE_NOT_FOUND, the same as a missing course. A
 * course whose exam is off is 404 COURSE_HAS_NO_EXAM, for the owner too (M21).
 */
async function examAccess(options: { db: Db; actor: Actor; courseId: string }): Promise<ExamAccess> {
  const { db, actor, courseId } = options;
  const userId = requireUserId(actor);
  const course = await findPlayerCourse({ db, id: courseId });
  if (!course) throw courseNotFoundError();
  if (ownsCourse({ actor, ownerId: course.ownerId })) {
    if (!course.examEnabled) throw courseHasNoExamError();
    return { preview: true, course };
  }
  const standing = await getCourseStanding({ db, userId, course });
  if (!standing.mayStudy) throw courseNotFoundError();
  if (!course.examEnabled) throw courseHasNoExamError();
  return { preview: false, course, userId, standing };
}

async function requireLearnerExam(options: { db: Db; actor: Actor; courseId: string }): Promise<LearnerExam> {
  const access = await examAccess(options);
  if (access.preview) throw examPreviewError();
  return access;
}

interface FinishOptions {
  db: Db;
  actor: Actor;
  exam: LearnerExam;
  tryId: string;
  now: number;
  /**
   * True only for a pass the learner submits now. A certificate issued later (after verifying, or on a read after the
   * deadline) pays its 100 points without a streak day: a streak day needs a learning action that day (spec).
   */
  payStreak: boolean;
}

/**
 * The statements that finish the course for a passed try, when the certificate's rule holds now; else an empty list.
 * The certificate copies the learner's name and the course title as they are now.
 */
async function finishSteps(options: FinishOptions): Promise<BatchStep[]> {
  const { db, actor, exam, tryId, now, payStreak } = options;
  const emailVerified = actor.kind === "user" && actor.emailVerified;
  if (certificatePlan({ emailVerified, lessonsDone: lessonsDoneForCertificate(exam.standing) }) !== "issue") return [];
  const fullName = await getCertificateName({ db, userId: exam.userId, now });
  // A try can't start without a name, and a saved name can't be cleared.
  if (fullName === null) throw new Error("a passed exam try without a certificate name");
  const { userId, course } = exam;
  return [
    ...courseCompletionSteps({ db, userId, courseId: course.id, now }),
    ...certificateIssueSteps({ db, userId, courseId: course.id, examTryId: tryId, fullName, courseTitle: course.title, now }),
    ...pointAwardSteps({ db, actor, courseOwnerId: course.ownerId, reason: "course_done", itemKey: course.id, now, payStreak }),
  ];
}

interface PassStepsOptions {
  db: Db;
  tryRow: ExamTryRow;
  /** When the try closed: its deadline for a deadline close. */
  closedAt: number;
  now: number;
  finish?: { actor: Actor; exam: LearnerExam };
  /** The learner submitted it now (not a deadline close noticed later). */
  payStreak: boolean;
  /** False when the course's exam is off now (the sweep, M21): the pass finishes nothing. */
  examEnabled: boolean;
}

/**
 * The statements a pass adds to its closing batch: the whole finish when the certificate's rule holds now (session
 * only); else the course's finish alone when every visible lesson is done at the pass, so the certificate waits only
 * for the email (or the learner's next read, after the sweep); else nothing (a lesson added during the try). Nothing
 * either when the course's exam is off now, or the learner already holds the certificate (claimed while the exam was
 * off, M21): the course was finished and paid then.
 */
async function passSteps(options: PassStepsOptions): Promise<BatchStep[]> {
  const { db, tryRow, closedAt, now, finish, payStreak, examEnabled } = options;
  if (!examEnabled) return [];
  if (await findMyCertificate({ db, userId: tryRow.userId, courseId: tryRow.courseId })) return [];
  if (finish) {
    const issue = await finishSteps({ db, ...finish, tryId: tryRow.id, now, payStreak });
    if (issue.length > 0) return issue;
  }
  const { userId, courseId } = tryRow;
  const lessonsDone = finish ? finish.exam.standing.examUnlocked : await courseLessonsDone({ db, userId, courseId });
  return lessonsDone ? courseCompletionSteps({ db, userId, courseId, now: closedAt }) : [];
}

interface CloseTryOptions {
  db: Db;
  tryRow: ExamTryRow;
  closedBy: "submit" | "deadline";
  now: number;
  /** The learner's session and standing, to finish the course in the same batch on a pass. The sweep has none. */
  finish?: { actor: Actor; exam: LearnerExam };
  /** The course's exam switch now. With a session (finish) it is on: examAccess refuses an exam that is off. */
  examEnabled?: boolean;
}

/**
 * Grades an open try from its copied keys and saved answers, and closes it in one batch: the try, each question's
 * right or wrong, and on a pass the course's finish (passSteps). A try closed by its deadline closes at the
 * deadline (it ended then, agreed), so the 24-hour wait counts from there whenever it is noticed. Returns false when
 * another request closed it first (its guard rolled this batch back).
 */
async function closeTry(options: CloseTryOptions) {
  const { db, tryRow, closedBy, now, finish, examEnabled = true } = options;
  const rows = await listTryAnswerKeys({ db, tryId: tryRow.id });
  const results = gradeCopiedAnswers(rows);
  const correctCount = results.filter(Boolean).length;
  const { scorePercent, passed } = quizScore({ correctCount, questionCount: tryRow.questionCount, passPercent: tryRow.passPercent });
  const scores = sectionScores(rows.map((row, index) => ({ sectionId: row.sectionId, correct: results[index] === true })));

  const closedAt = closedBy === "deadline" ? tryRow.deadlineAt : now;
  const steps: BatchStep[] = [
    {
      statement: closeTryStatement({
        db,
        tryId: tryRow.id,
        status: passed ? "passed" : "failed",
        closedBy,
        closedAt,
        correctCount,
        scorePercent,
        sectionScoresJson: JSON.stringify(scores),
      }),
      expectRows: 1,
    },
    { statement: markCorrectStatement({ db, tryId: tryRow.id, correctPositions: rows.filter((_, index) => results[index]).map((row) => row.position) }) },
  ];
  if (passed) steps.push(...(await passSteps({ db, tryRow, closedAt, now, finish, payStreak: closedBy === "submit", examEnabled })));
  try {
    await runBatch({ db, steps });
    return true;
  } catch (error) {
    if (isBatchGuardError(error)) return false;
    throw error;
  }
}

/**
 * Brings the learner's exam up to date before any answer: closes an open try whose time and grace ran out, and issues
 * the certificate of a pass whose rule holds now (a pass closed by the sweep, or before the email was verified or a
 * new lesson was done). Safe to run twice at once: the try's close and the certificate's unique keys allow one.
 */
async function settleExam(options: { db: Db; actor: Actor; exam: LearnerExam; now: number }) {
  const { db, actor, exam, now } = options;
  let tries = await listMyTries({ db, userId: exam.userId, courseId: exam.course.id });
  const open = tries.find((row) => row.status === "open");
  if (open && !acceptsAnswers({ deadlineAt: open.deadlineAt, now })) {
    await closeTry({ db, tryRow: open, closedBy: "deadline", now, finish: { actor, exam } });
    tries = await listMyTries({ db, userId: exam.userId, courseId: exam.course.id });
  }

  let certificate = await findMyCertificate({ db, userId: exam.userId, courseId: exam.course.id });
  const passedTry = tries.find((row) => row.status === "passed");
  if (passedTry && !certificate && (await issueWaitingCertificate({ db, actor, exam, tryId: passedTry.id, now }))) {
    certificate = await findMyCertificate({ db, userId: exam.userId, courseId: exam.course.id });
  }
  return { tries, certificate };
}

/**
 * Issues the certificate of an earlier pass whose rule holds now, with its 100 points and no streak day. Returns
 * whether it tried (the rule held). Safe to run twice at once: the certificate's unique keys let one batch through,
 * and the other's points roll back with it.
 */
async function issueWaitingCertificate(options: { db: Db; actor: Actor; exam: LearnerExam; tryId: string; now: number }) {
  const steps = await finishSteps({ ...options, payStreak: false });
  if (steps.length === 0) return false;
  try {
    await runBatch({ db: options.db, steps });
  } catch (error) {
    // Another request issued it first.
    if (!isCertificateAlreadyIssued(error)) throw error;
  }
  return true;
}

export interface IssueWaitingCertificatesOptions {
  db: Db;
  /** The session's actor, just verified. */
  actor: Actor;
  now: number;
}

/**
 * Run when a learner verifies their email: issues every certificate that waited for it (an exam passed before
 * verifying), each with its 100 points and no streak day, the same way the next exam page read would. A pass still
 * missing a lesson waits for that lesson as before. Safe to run twice: a course with a certificate is skipped, and the
 * certificate's unique keys stop a race.
 */
export async function issueWaitingCertificates(options: IssueWaitingCertificatesOptions) {
  const { db, actor, now } = options;
  if (actor.kind !== "user") return { issued: 0 };
  const userId = actor.userId;
  const passes = await listPassedTriesOfUser({ db, userId });
  if (passes.length === 0) return { issued: 0 };
  const courses = await listPlayerCourses({ db, ids: passes.map((row) => row.courseId) });
  let issued = 0;
  for (const course of courses) {
    // With the exam off, the certificate comes from certificate.claim (M21). A taken-down course issues none until it is
    // restored: the exam page issues it then (M28).
    if (course.status === "taken_down") continue;
    if (!course.examEnabled || ownsCourse({ actor, ownerId: course.ownerId })) continue;
    const passedTry = passes.find((row) => row.courseId === course.id);
    if (!passedTry || (await findMyCertificate({ db, userId, courseId: course.id }))) continue;
    const standing = await getCourseStanding({ db, userId, course });
    if (await issueWaitingCertificate({ db, actor, exam: { course, userId, standing }, tryId: passedTry.id, now })) issued += 1;
  }
  return { issued };
}

async function learnerView(options: { db: Db; actor: Actor; exam: LearnerExam; now: number }): Promise<ExamView> {
  const { db, actor, exam, now } = options;
  const { course, userId, standing } = exam;
  const { tries, certificate } = await settleExam({ db, actor, exam, now });
  const open = tries.find((row) => row.status === "open") ?? null;
  const passedTry = tries.find((row) => row.status === "passed") ?? null;
  const closed = tries.filter((row) => row.status !== "open");
  const lastClosed = closed.at(-1) ?? null;
  const next = nextTry({ closedTries: closed.map((row) => ({ tryNumber: row.tryNumber, closedAt: row.closedAt ?? row.deadlineAt })), now });

  const [certificateName, questionRows, titles] = await Promise.all([
    getCertificateName({ db, userId, now }),
    open ? listTryQuestionsForLearner({ db, userId, tryId: open.id }) : [],
    lastClosed ? listSectionTitles({ db, ids: parseSectionScores(lastClosed.sectionScoresJson).map((score) => score.sectionId) }) : [],
  ]);

  const status = examStatus({ tries, examUnlocked: standing.examUnlocked, now });

  const emailVerified = actor.kind === "user" && actor.emailVerified;
  const pending = passedTry && !certificate ? certificatePlan({ emailVerified, lessonsDone: lessonsDoneForCertificate(standing) }) : null;
  const questionsPerTry = open?.questionCount ?? course.examQuestionsPerTry;
  return {
    course: { id: course.id, title: course.title },
    status,
    lessonsLeft: standing.lessonsLeft,
    questionsPerTry,
    timeLimitSeconds: questionsPerTry * EXAM_SECONDS_PER_QUESTION,
    passPercent: open?.passPercent ?? EXAM_PASS_PERCENT,
    certificateName,
    triesUsed: closed.length,
    triesLeftBeforeWait: passedTry ? 0 : next.triesLeftBeforeWait,
    retryAt: passedTry ? null : next.retryAt,
    openTry: open
      ? { id: open.id, tryNumber: open.tryNumber, startedAt: open.startedAt, deadlineAt: open.deadlineAt, questions: questionRows.map(toExamQuestion) }
      : null,
    lastTry: lastClosed ? toExamTryResult({ row: lastClosed, titles }) : null,
    certificate: certificate ? { id: certificate.id, fullName: certificate.fullName, issuedAt: certificate.issuedAt } : null,
    certificatePending: pending === "issue" ? null : pending,
    serverNow: now,
  };
}

interface PreviewViewOptions {
  course: PlayerCourse;
  now: number;
}

function previewView(options: PreviewViewOptions): ExamView {
  const { course, now } = options;
  return {
    course: { id: course.id, title: course.title },
    status: "preview",
    lessonsLeft: 0,
    questionsPerTry: course.examQuestionsPerTry,
    timeLimitSeconds: course.examQuestionsPerTry * EXAM_SECONDS_PER_QUESTION,
    passPercent: EXAM_PASS_PERCENT,
    certificateName: null,
    triesUsed: 0,
    triesLeftBeforeWait: 0,
    retryAt: null,
    openTry: null,
    lastTry: null,
    certificate: null,
    certificatePending: null,
    serverNow: now,
  };
}

export interface ExamPageOptions {
  db: Db;
  actor: Actor;
  courseId: string;
  now: number;
}

/** The exam page. Closes a try whose time ran out and issues a pending certificate first (see settleExam). */
export async function getExam(options: ExamPageOptions): Promise<ExamView> {
  const { db, actor, courseId, now } = options;
  const access = await examAccess({ db, actor, courseId });
  if (access.preview) return previewView({ course: access.course, now });
  return learnerView({ db, actor, exam: access, now });
}

export interface StartExamOptions extends ExamPageOptions {
  /** Returns the items in a random order. Tests pass a fixed one. */
  shuffle?: <T>(items: readonly T[]) => T[];
}

/**
 * Starts a try, or returns the open one (agreed: one open try; starting again returns it). Checks, in order: no pass
 * yet, every visible lesson done, a certificate name, and the 24-hour wait after every third try. The try's questions
 * are drawn and copied with their keys in the same batch as the try. Two racing starts: the unique indexes let one
 * insert win, and the other returns the winner's try.
 */
export async function startExam(options: StartExamOptions): Promise<ExamView> {
  const { db, actor, courseId, now, shuffle } = options;
  const exam = await requireLearnerExam({ db, actor, courseId });
  const { tries } = await settleExam({ db, actor, exam, now });
  if (tries.some((row) => row.status === "passed")) throw examAlreadyPassedError();
  if (tries.some((row) => row.status === "open")) return learnerView({ db, actor, exam, now });
  if (!exam.standing.examUnlocked) throw examLockedError(exam.standing.lessonsLeft);
  if ((await getCertificateName({ db, userId: exam.userId, now })) === null) throw certificateNameRequiredError();
  const next = nextTry({ closedTries: tries.map((row) => ({ tryNumber: row.tryNumber, closedAt: row.closedAt ?? row.deadlineAt })), now });
  if (next.retryAt !== null) throw examWaitError(next.retryAt);

  const questionCount = exam.course.examQuestionsPerTry;
  const copies = await drawExamQuestions({ db, courseId: exam.course.id, count: questionCount, shuffle });
  if (!copies) throw examNotReadyError();
  const tryId = newId();
  try {
    await runBatch({
      db,
      steps: [
        {
          statement: insertTryStatement({
            db,
            id: tryId,
            userId: exam.userId,
            courseId: exam.course.id,
            tryNumber: next.tryNumber,
            questionCount,
            passPercent: EXAM_PASS_PERCENT,
            startedAt: now,
            deadlineAt: examDeadline({ startedAt: now, questionCount }),
          }),
        },
        ...insertTryQuestionsStatements({ db, tryId, copies }).map((statement) => ({ statement })),
      ],
    });
  } catch (error) {
    // Another start made the try first (one open try, one try per number): return that one.
    if (!isUniqueViolation({ error, indexName: "exam_tries." })) throw error;
  }
  return learnerView({ db, actor, exam, now });
}

export interface SaveExamAnswerOptions {
  db: Db;
  actor: Actor;
  input: ExamSaveAnswerInput;
  now: number;
}

/**
 * Saves one answer of the caller's open try, only until deadline + 30 seconds (agreed grace) and while the course's
 * exam is on (M21; checked inside the statement). Anything later, a closed try or another learner's try is 409
 * EXAM_TRY_CLOSED and nothing changes; the page then reads the exam again. A try of a course whose exam is off now is
 * 404 COURSE_HAS_NO_EXAM, and one of a course the admin took down is 404 COURSE_NOT_FOUND (M28), both also decided in SQL.
 */
export async function saveExamAnswer(options: SaveExamAnswerOptions) {
  const { db, actor, input, now } = options;
  const userId = requireUserId(actor);
  const { tryId, position, answer } = input;
  try {
    await runBatch({
      db,
      steps: [{
        statement: saveAnswerStatement({
          db,
          userId,
          tryId,
          position,
          answerJson: answer === null ? null : JSON.stringify(answer),
          graceMs: GRACE_MS,
          now,
          courseCondition: (courseId) => courseExamOnCondition({ courseId }),
        }),
        expectRows: 1,
      }],
    });
  } catch (error) {
    if (!isBatchGuardError(error)) throw error;
    const tryRow = await findMyTry({ db, userId, tryId });
    const course = tryRow ? await findPlayerCourse({ db, id: tryRow.courseId }) : undefined;
    if (course?.status === "taken_down") throw courseNotFoundError();
    if (course && !course.examEnabled) throw courseHasNoExamError();
    throw examTryClosedError();
  }
  return { savedAt: now };
}

export interface SubmitExamOptions {
  db: Db;
  actor: Actor;
  input: ExamSubmitInput;
  now: number;
}

/**
 * Grades the saved answers and closes the try. A submit after deadline + 30 seconds closes it as a deadline close
 * (graded the same way: answers saved in time). A double submit, or a submit of a try already closed, closes nothing
 * and answers with the result, so only one certificate is ever issued.
 */
export async function submitExam(options: SubmitExamOptions): Promise<ExamView> {
  const { db, actor, input, now } = options;
  const exam = await requireLearnerExam({ db, actor, courseId: input.courseId });
  const tryRow = await findMyTry({ db, userId: exam.userId, tryId: input.tryId });
  if (!tryRow || tryRow.courseId !== exam.course.id) throw examTryNotFoundError();
  if (tryRow.status === "open") {
    const closedBy = acceptsAnswers({ deadlineAt: tryRow.deadlineAt, now }) ? "submit" : "deadline";
    await closeTry({ db, tryRow, closedBy, now, finish: { actor, exam } });
  }
  return learnerView({ db, actor, exam, now });
}

export interface CloseExpiredTriesOptions {
  db: Db;
  now: number;
  /** Tries closed per run at most; the next run takes the rest. */
  limit?: number;
}

/**
 * The 5-minute sweep: closes and grades open tries whose time and grace ran out, so an abandoned try counts as one of
 * the three (agreed) even if the learner never comes back. It has no session, so a pass found here gets its
 * certificate on the learner's next exam page read. A try of a course whose exam is off now is closed and graded but
 * finishes nothing (M21), and so is one of a taken-down course (M28): it counts as a try, and a pass gets its certificate
 * on the learner's first exam page read after the course is restored. Safe to run twice or beside a learner's read: each
 * close is guarded on the try still being open.
 */
export async function closeExpiredTries(options: CloseExpiredTriesOptions) {
  const { db, now, limit = 50 } = options;
  const expired = await listExpiredOpenTries({ db, deadlineBefore: now - GRACE_MS, limit });
  const courses = await listPlayerCourses({ db, ids: expired.map((row) => row.courseId) });
  const examOn = new Set(courses.filter((course) => course.examEnabled && course.status !== "taken_down").map((course) => course.id));
  let closed = 0;
  for (const tryRow of expired) {
    if (await closeTry({ db, tryRow, closedBy: "deadline", now, examEnabled: examOn.has(tryRow.courseId) })) closed += 1;
  }
  return { closed };
}
