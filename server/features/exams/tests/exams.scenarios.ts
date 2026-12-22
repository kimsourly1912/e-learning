// The final exam tests, written once and run on SQLite (exams.service.test.ts) and on local D1 (exams.d1.test.ts):
// the start (try plus copied questions), the close with the course finish, the certificate and the points share
// batches whose guards and unique keys must hold on both drivers. Every test uses its own course and user ids,
// so one database can hold them all.
import { and, eq, sql } from "drizzle-orm";
import { expect, it } from "vitest";
import { courses } from "#server/db/schema/courses";
import { examTryQuestions } from "#server/db/schema/exams";
import { learnerStats, pointEvents, userBadges } from "#server/db/schema/points";
import { courseProgress } from "#server/db/schema/progress";
import { createLesson, getLesson, updateLesson } from "#server/features/courses/lessons.service";
import { createQuestion, getQuestion, removeQuestion, updateQuestion } from "#server/features/courses/questions.service";
import { createSection } from "#server/features/courses/sections.service";
import { authorContext, changeLiveCourse, singleChoice } from "#server/features/courses/tests/fixtures";
import { closeExpiredTries, getExam, issueWaitingCertificates, saveExamAnswer, startExam, submitExam } from "#server/features/exams/exams.service";
import { carryOver } from "#server/features/progress/progress.service";
import { buildLearnerCourse, unpublish } from "#server/features/progress/tests/fixtures";
import { createMemoryFileStore } from "#server/testing/files";
import type { Db } from "#server/utils/db";
import {
  answerTry,
  AUTHOR,
  certificatesOf,
  courseDonePoints,
  errorOf,
  finishLessons,
  HOUR,
  learnerActor,
  newExamLearner,
  SECOND,
  setCertificateName,
  T0,
  triesOf,
  TRY_MS,
} from "./fixtures";

interface StreakDaysOfOptions {
  db: Db;
  userId: string;
}

async function streakDaysOf(options: StreakDaysOfOptions) {
  const { db, userId } = options;
  const rows = await db.select({ itemKey: pointEvents.itemKey }).from(pointEvents).where(and(eq(pointEvents.userId, userId), eq(pointEvents.reason, "streak_day"))).all();
  return rows.map((row) => row.itemKey).sort();
}


interface AddVideoLessonOptions {
  db: Db;
  course: { courseId: string; sectionId: string };
}

/** A video lesson added to the published course through an update (M23). Returns the new lesson's view (`id`). */
async function addVideoLesson(options: AddVideoLessonOptions) {
  const { db, course } = options;
  let added = { id: "" };
  await changeLiveCourse({
    db,
    courseId: course.courseId,
    change: async () => {
    added = await createLesson({ ...authorContext(db), input: { type: "video", sectionId: course.sectionId, title: "New", durationSeconds: 60, video: { source: "youtube", ref: "dQw4w9WgXcQ" } } });
  },
  });
  return added;
}

export function defineExamTests(getDb: () => Db) {
  let counter = 0;

  /** A learner who finished every lesson and typed a certificate name: ready for a first try. */
  async function ready(options: { emailVerified?: boolean } = {}) {
    counter += 1;
    const db = getDb();
    const { course, learner, userId } = await newExamLearner({
      db,
      key: `exam-course-${counter}`,
      userId: `exam-learner-${counter}`,
      emailVerified: options.emailVerified,
    });
    await finishLessons({ db, actor: learner, course, now: T0 });
    await setCertificateName({ db, userId, now: T0 });
    const courseId = course.courseId;
    return { db, course, learner, userId, courseId };
  }

  it("stays locked until every visible lesson is done, carried-over videos included", async () => {
    counter += 1;
    const db = getDb();
    const { course, learner, userId } = await newExamLearner({
      db,
      key: `exam-locked-${counter}`,
      userId: `exam-locked-${counter}`,
    });
    await setCertificateName({ db, userId, now: T0 });
    // A learner who never opened the course sees it locked too (a published course is open to every learner).
    expect(await getExam({ db, actor: learner, courseId: course.courseId, now: T0 })).toMatchObject({ status: "locked", lessonsLeft: 3, openTry: null });
    expect(await errorOf(startExam({ db, actor: learner, courseId: course.courseId, now: T0 }))).toMatchObject({ code: "EXAM_LOCKED", status: 409, data: { lessonsLeft: 3 } });

    // The video as a carryover (watched before sign-up): it counts toward the unlock (owner's decision, Dec 11, M8).
    await carryOver({ db, actor: learner, input: { lessonIds: [course.videoId] }, now: T0 });
    expect((await getExam({ db, actor: learner, courseId: course.courseId, now: T0 })).lessonsLeft).toBe(2);
    await finishLessons({ db, actor: learner, course, now: T0 });
    // The empty quiz lesson is hidden and not part of the finish rule.
    expect(await getExam({ db, actor: learner, courseId: course.courseId, now: T0 })).toMatchObject({ status: "ready", lessonsLeft: 0, questionsPerTry: 10, timeLimitSeconds: 600, passPercent: 70, triesLeftBeforeWait: 3 });
  });

  it("asks for the certificate name before the first try", async () => {
    counter += 1;
    const db = getDb();
    const { course, learner, userId } = await newExamLearner({
      db,
      key: `exam-name-${counter}`,
      userId: `exam-name-${counter}`,
    });
    await finishLessons({ db, actor: learner, course, now: T0 });
    expect((await getExam({ db, actor: learner, courseId: course.courseId, now: T0 })).certificateName).toBeNull();
    expect(await errorOf(startExam({ db, actor: learner, courseId: course.courseId, now: T0 }))).toMatchObject({ code: "CERTIFICATE_NAME_REQUIRED", status: 409 });
    expect(await triesOf({ db, userId })).toEqual([]);
    await setCertificateName({ db, userId, name: "  José   O’Neil-Sok ", now: T0 });
    const view = await startExam({ db, actor: learner, courseId: course.courseId, now: T0 });
    expect(view).toMatchObject({ status: "open", certificateName: "José O'Neil-Sok" });
  });

  it("fixes the questions at the start: the same order and choices on every read, and starting again returns the open try", async () => {
    const { db, learner, userId, courseId } = await ready();
    const started = await startExam({ db, actor: learner, courseId, now: T0 });
    expect(started.status).toBe("open");
    expect(started.openTry).toMatchObject({ tryNumber: 1, startedAt: T0, deadlineAt: T0 + TRY_MS });
    expect(started.openTry?.questions.map((question) => question.position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(new Set(started.openTry?.questions.map((question) => question.prompt)).size).toBe(10);

    const again = await startExam({ db, actor: learner, courseId, now: T0 + 5 * SECOND });
    const read = await getExam({ db, actor: learner, courseId, now: T0 + 10 * SECOND });
    expect(again.openTry).toEqual(started.openTry);
    expect(read.openTry).toEqual(started.openTry);
    expect(await triesOf({ db, userId })).toHaveLength(1);
  });

  it("shuffles the choices of each drawn question when the try starts", async () => {
    const { db, learner, courseId } = await ready();
    const reverse = <T>(items: readonly T[]) => [...items].reverse();
    const view = await startExam({ db, actor: learner, courseId, now: T0, shuffle: reverse });
    for (const question of view.openTry!.questions) {
      if (question.type !== "single") throw new Error("single choice expected");
      expect(question.choices.map((choice) => choice.text)).toEqual(["No", "Yes"]);
    }
  });

  it("sends no answers: questions carry only their position, prompt, choices and the learner's own saved answer", async () => {
    const { db, learner, courseId } = await ready();
    const view = await startExam({ db, actor: learner, courseId, now: T0 });
    const question = view.openTry!.questions[0]!;
    expect(Object.keys(question).sort()).toEqual(["answer", "choices", "position", "prompt", "type"]);
    if (question.type !== "single") throw new Error("single choice expected");
    expect(question.choices.map((choice) => Object.keys(choice).sort())).toEqual([["id", "text"], ["id", "text"]]);
    expect(question.answer).toBeNull();
    const text = JSON.stringify(view);
    expect(text).not.toMatch(/correct"|accepted|answerKey|answer_key|explanation|questionId|"version"/);
  });

  it("two racing starts give one open try", async () => {
    const { db, learner, userId, courseId } = await ready();
    const [first, second] = await Promise.all([
      startExam({ db, actor: learner, courseId, now: T0 }),
      startExam({ db, actor: learner, courseId, now: T0 }),
    ]);
    expect(first.openTry?.id).toBeDefined();
    expect(second.openTry?.id).toBe(first.openTry?.id);
    expect(await triesOf({ db, userId })).toEqual([{ tryNumber: 1, status: "open", closedBy: null, closedAt: null, scorePercent: null }]);
  });

  it("a pass, in one batch: the try passed, the course finished, one certificate, 100 points and the course badge; no retake", async () => {
    const { db, course, learner, userId, courseId } = await ready();
    const started = await startExam({ db, actor: learner, courseId, now: T0 });
    await answerTry({ db, actor: learner, view: started, right: 7, now: T0 + SECOND });
    const passed = await submitExam({ db, actor: learner, input: { courseId, tryId: started.openTry!.id }, now: T0 + 2 * SECOND });

    expect(passed).toMatchObject({ status: "passed", openTry: null, certificatePending: null, triesUsed: 1, triesLeftBeforeWait: 0, retryAt: null });
    expect(passed.lastTry).toMatchObject({ tryNumber: 1, passed: true, scorePercent: 70, correctCount: 7, questionCount: 10, closedBy: "submit", closedAt: T0 + 2 * SECOND });
    const [certificate] = await certificatesOf({ db, userId });
    expect(certificate).toMatchObject({ courseId: course.courseId, examTryId: started.openTry!.id, fullName: "Dara Sok", courseTitle: "Intro to SQL", issuedAt: T0 + 2 * SECOND, version: 1 });
    expect(certificate!.id).toMatch(/^[0-9A-Za-z]{22}$/);
    expect(passed.certificate).toEqual({ id: certificate!.id, fullName: "Dara Sok", issuedAt: T0 + 2 * SECOND });
    const progress = await db.select().from(courseProgress).where(and(eq(courseProgress.userId, userId), eq(courseProgress.courseId, course.courseId))).get();
    expect(progress?.completedAt).toBe(T0 + 2 * SECOND);
    expect(await courseDonePoints({ db, userId })).toEqual([{ points: 100, itemKey: course.courseId }]);
    const badges = await db.select({ badge: userBadges.badge }).from(userBadges).where(eq(userBadges.userId, userId)).all();
    expect(badges.map((row) => row.badge).sort()).toEqual(["first_course", "first_lesson"]);

    expect(await errorOf(startExam({ db, actor: learner, courseId, now: T0 + HOUR }))).toMatchObject({ code: "EXAM_ALREADY_PASSED", status: 409 });
    // Later reads change nothing.
    await getExam({ db, actor: learner, courseId, now: T0 + HOUR });
    expect(await certificatesOf({ db, userId })).toHaveLength(1);
    expect(await courseDonePoints({ db, userId })).toHaveLength(1);
  });

  it("a double submit issues one certificate and pays once", async () => {
    const { db, learner, userId, courseId } = await ready();
    const started = await startExam({ db, actor: learner, courseId, now: T0 });
    await answerTry({ db, actor: learner, view: started, right: 10, now: T0 + SECOND });
    const input = { courseId, tryId: started.openTry!.id };
    const results = await Promise.all([
      submitExam({ db, actor: learner, input, now: T0 + 2 * SECOND }),
      submitExam({ db, actor: learner, input, now: T0 + 2 * SECOND }),
    ]);
    expect(results.map((result) => result.status)).toEqual(["passed", "passed"]);
    expect(await certificatesOf({ db, userId })).toHaveLength(1);
    expect(await courseDonePoints({ db, userId })).toHaveLength(1);
    expect(await triesOf({ db, userId })).toEqual([{ tryNumber: 1, status: "passed", closedBy: "submit", closedAt: T0 + 2 * SECOND, scorePercent: 100 }]);
  });

  it("a failed try shows section scores, never answers, and pays nothing", async () => {
    const { db, course, learner, userId, courseId } = await ready();
    // A second section with its own pool questions, so the try draws from two sections.
    const context = authorContext(db);
    await changeLiveCourse({
      db,
      courseId: course.courseId,
      change: async () => {
      const withSection = await createSection({ ...context, input: { courseId: course.courseId, title: "Joins" } });
      const joins = withSection.sections.find((section) => section.title === "Joins")!;
      for (let n = 1; n <= 20; n += 1) await createQuestion({ ...context, input: { pool: "exam", sectionId: joins.id, question: singleChoice({
        n: 100 + n,
      }) } });
    },
    });

    const started = await startExam({ db, actor: learner, courseId, now: T0 });
    await answerTry({ db, actor: learner, view: started, right: 6, now: T0 + SECOND });
    const failed = await submitExam({ db, actor: learner, input: { courseId, tryId: started.openTry!.id }, now: T0 + 2 * SECOND });
    expect(failed).toMatchObject({ status: "ready", certificate: null, triesUsed: 1, triesLeftBeforeWait: 2 });
    expect(failed.lastTry).toMatchObject({ passed: false, scorePercent: 60, correctCount: 6, questionCount: 10 });
    const sections = failed.lastTry!.sections;
    // Sections in outline order, each with its right answers and questions, adding up to the whole try.
    expect(sections.map((section) => section.title).every((title) => ["Basics", "Joins"].includes(title))).toBe(true);
    expect(sections.reduce((sum, section) => sum + section.total, 0)).toBe(10);
    expect(sections.reduce((sum, section) => sum + section.correct, 0)).toBe(6);
    expect(Object.keys(failed.lastTry!).sort()).toEqual(["closedAt", "closedBy", "correctCount", "passed", "questionCount", "scorePercent", "sections", "tryNumber"]);
    expect(await certificatesOf({ db, userId })).toEqual([]);
    expect(await courseDonePoints({ db, userId })).toEqual([]);
  });

  it("try 4 waits 24 hours after try 3 closed", async () => {
    const { db, learner, userId, courseId } = await ready();
    let now = T0;
    for (let n = 1; n <= 3; n += 1) {
      const view = await startExam({ db, actor: learner, courseId, now });
      expect(view.openTry?.tryNumber).toBe(n);
      // Blanks count as wrong.
      await submitExam({ db, actor: learner, input: { courseId, tryId: view.openTry!.id }, now: now + SECOND });
      now += 2 * SECOND;
    }
    const try3ClosedAt = now - SECOND;
    const waiting = await getExam({ db, actor: learner, courseId, now });
    expect(waiting).toMatchObject({ status: "waiting", triesUsed: 3, triesLeftBeforeWait: 0, retryAt: try3ClosedAt + 24 * HOUR });
    expect(await errorOf(startExam({ db, actor: learner, courseId, now: try3ClosedAt + 24 * HOUR - 1 }))).toMatchObject({
      code: "EXAM_WAIT",
      status: 409,
      data: { retryAt: try3ClosedAt + 24 * HOUR },
    });
    const fourth = await startExam({ db, actor: learner, courseId, now: try3ClosedAt + 24 * HOUR });
    expect(fourth.openTry?.tryNumber).toBe(4);
    expect(fourth.triesLeftBeforeWait).toBe(3);
    expect((await triesOf({ db, userId })).map((row) => row.status)).toEqual(["failed", "failed", "failed", "open"]);
  });

  it("an answer at deadline + 30 s is saved; at deadline + 31 s it is 409 EXAM_TRY_CLOSED", async () => {
    const { db, learner, userId, courseId } = await ready();
    const view = await startExam({ db, actor: learner, courseId, now: T0 });
    const tryId = view.openTry!.id;
    const deadline = view.openTry!.deadlineAt;
    expect(deadline).toBe(T0 + TRY_MS);
    const answer = { type: "true_false" as const, value: true };
    expect(await saveExamAnswer({ db, actor: learner, input: { tryId, position: 1, answer }, now: deadline + 30 * SECOND })).toEqual({ savedAt: deadline + 30 * SECOND });
    expect(await errorOf(saveExamAnswer({ db, actor: learner, input: { tryId, position: 2, answer }, now: deadline + 31 * SECOND }))).toMatchObject({ code: "EXAM_TRY_CLOSED", status: 409 });
    const saved = await db.select({ position: examTryQuestions.position, answerJson: examTryQuestions.answerJson, answeredAt: examTryQuestions.answeredAt }).from(examTryQuestions).where(eq(examTryQuestions.tryId, tryId)).orderBy(examTryQuestions.position).limit(2).all();
    expect(saved).toEqual([
      { position: 1, answerJson: JSON.stringify(answer), answeredAt: deadline + 30 * SECOND },
      { position: 2, answerJson: null, answeredAt: null },
    ]);
    expect((await triesOf({ db, userId }))[0]?.status).toBe("open");
  });

  it("an answer can be changed and cleared while the try is open", async () => {
    const { db, learner, courseId } = await ready();
    const view = await startExam({ db, actor: learner, courseId, now: T0 });
    const tryId = view.openTry!.id;
    await saveExamAnswer({ db, actor: learner, input: { tryId, position: 3, answer: { type: "true_false", value: true } }, now: T0 + SECOND });
    await saveExamAnswer({ db, actor: learner, input: { tryId, position: 3, answer: { type: "true_false", value: false } }, now: T0 + 2 * SECOND });
    expect((await getExam({ db, actor: learner, courseId, now: T0 + 3 * SECOND })).openTry?.questions[2]?.answer).toEqual({ type: "true_false", value: false });
    await saveExamAnswer({ db, actor: learner, input: { tryId, position: 3, answer: null }, now: T0 + 4 * SECOND });
    expect((await getExam({ db, actor: learner, courseId, now: T0 + 5 * SECOND })).openTry?.questions[2]?.answer).toBeNull();
  });

  it("a try abandoned and closed by the sweep counts as a try, closed at its deadline", async () => {
    const { db, learner, userId, courseId } = await ready();
    const view = await startExam({ db, actor: learner, courseId, now: T0 });
    const deadline = view.openTry!.deadlineAt;
    await answerTry({ db, actor: learner, view, right: 3, now: T0 + SECOND });
    // Within the grace the sweep leaves it open. (On D1 the tests share one database, so other tests' tries may be
    // closed too; only this learner's try is checked.)
    await closeExpiredTries({ db, now: deadline + 30 * SECOND });
    expect((await triesOf({ db, userId }))[0]?.status).toBe("open");
    expect((await closeExpiredTries({ db, now: deadline + 31 * SECOND })).closed).toBeGreaterThanOrEqual(1);
    // A second run closes nothing more.
    expect(await closeExpiredTries({ db, now: deadline + 32 * SECOND })).toEqual({ closed: 0 });
    expect(await triesOf({ db, userId })).toEqual([{ tryNumber: 1, status: "failed", closedBy: "deadline", closedAt: deadline, scorePercent: 30 }]);
    expect(await getExam({ db, actor: learner, courseId, now: deadline + HOUR })).toMatchObject({
      status: "ready",
      triesUsed: 1,
      triesLeftBeforeWait: 2,
      lastTry: { tryNumber: 1, passed: false, closedBy: "deadline", scorePercent: 30 },
    });
  });

  it("a pass closed by the sweep gets its certificate on the learner's next exam page read", async () => {
    const { db, learner, userId, courseId } = await ready();
    const view = await startExam({ db, actor: learner, courseId, now: T0 });
    const deadline = view.openTry!.deadlineAt;
    await answerTry({ db, actor: learner, view, right: 8, now: T0 + SECOND });
    await closeExpiredTries({ db, now: deadline + HOUR });
    expect((await triesOf({ db, userId }))[0]).toMatchObject({ status: "passed", closedBy: "deadline", closedAt: deadline });
    expect(await certificatesOf({ db, userId })).toEqual([]);
    const read = await getExam({ db, actor: learner, courseId, now: deadline + 2 * HOUR });
    expect(read).toMatchObject({ status: "passed", certificatePending: null });
    expect(await certificatesOf({ db, userId })).toHaveLength(1);
    expect(await courseDonePoints({ db, userId })).toHaveLength(1);
  });

  it("a read after the deadline closes the try first, graded on the answers saved in time", async () => {
    const { db, learner, userId, courseId } = await ready();
    const view = await startExam({ db, actor: learner, courseId, now: T0 });
    const deadline = view.openTry!.deadlineAt;
    await answerTry({ db, actor: learner, view, right: 9, now: T0 + SECOND });
    const read = await getExam({ db, actor: learner, courseId, now: deadline + 31 * SECOND });
    expect(read).toMatchObject({ status: "passed", openTry: null, lastTry: { closedBy: "deadline", scorePercent: 90 } });
    expect(await certificatesOf({ db, userId })).toHaveLength(1);
  });

  it("a submit after deadline + 30 s closes the try as a deadline close", async () => {
    const { db, learner, userId, courseId } = await ready();
    const view = await startExam({ db, actor: learner, courseId, now: T0 });
    const deadline = view.openTry!.deadlineAt;
    const late = await submitExam({ db, actor: learner, input: { courseId, tryId: view.openTry!.id }, now: deadline + 31 * SECOND });
    expect(late.lastTry).toMatchObject({ closedBy: "deadline", closedAt: deadline, scorePercent: 0 });
    expect((await triesOf({ db, userId }))[0]?.status).toBe("failed");
  });

  it("an edit to a question mid-try doesn't change what the try shows or how it is graded", async () => {
    const { db, course, learner, userId, courseId } = await ready();
    const view = await startExam({ db, actor: learner, courseId, now: T0 });
    const copies = await db.select({ questionId: examTryQuestions.questionId }).from(examTryQuestions).where(eq(examTryQuestions.tryId, view.openTry!.id)).orderBy(examTryQuestions.position).all();
    const context = authorContext(db);
    // The author flips the right answer of question 1 and removes question 2 from the pool, mid-try (adding one first,
    // so the pool stays at the minimum), and publishes that update (M23).
    await changeLiveCourse({
      db,
      courseId: course.courseId,
      change: async () => {
      await createQuestion({ ...context, input: { pool: "exam", sectionId: course.sectionId, question: singleChoice({
        n: 99,
      }) } });
      const first = await getQuestion({ db, actorId: "author-1", id: copies[0]!.questionId });
      await updateQuestion({
        ...context,
        input: { id: first.id, expectedVersion: first.version, question: { type: "single", prompt: "Changed?", explanation: null, choices: [{ text: "Yes", correct: false }, { text: "No", correct: true }] } },
      });
      const second = await getQuestion({ db, actorId: "author-1", id: copies[1]!.questionId });
      await removeQuestion({ ...context, input: { id: second.id, expectedVersion: second.version } });
    },
    });

    const reread = await getExam({ db, actor: learner, courseId, now: T0 + SECOND });
    expect(reread.openTry).toEqual(view.openTry);
    await answerTry({ db, actor: learner, view: reread, right: 10, now: T0 + 2 * SECOND });
    const result = await submitExam({ db, actor: learner, input: { courseId, tryId: view.openTry!.id }, now: T0 + 3 * SECOND });
    expect(result.lastTry).toMatchObject({ passed: true, scorePercent: 100 });
    expect(await certificatesOf({ db, userId })).toHaveLength(1);
  });

  it("an unverified learner keeps the pass; the certificate and points wait for a verified email", async () => {
    const { db, learner, userId, courseId } = await ready({ emailVerified: false });
    const view = await startExam({ db, actor: learner, courseId, now: T0 });
    await answerTry({ db, actor: learner, view, right: 10, now: T0 + SECOND });
    const passed = await submitExam({ db, actor: learner, input: { courseId, tryId: view.openTry!.id }, now: T0 + 2 * SECOND });
    expect(passed).toMatchObject({ status: "passed", certificate: null, certificatePending: "verify_email" });
    expect(await certificatesOf({ db, userId })).toEqual([]);
    expect(await courseDonePoints({ db, userId })).toEqual([]);

    // After verifying, the next exam page read issues it (the session now says verified).
    const verified = learnerActor({ userId, emailVerified: true });
    const later = await getExam({ db, actor: verified, courseId, now: T0 + HOUR });
    expect(later).toMatchObject({ status: "passed", certificatePending: null, certificate: { fullName: "Dara Sok", issuedAt: T0 + HOUR } });
    expect(await certificatesOf({ db, userId })).toHaveLength(1);
    expect(await courseDonePoints({ db, userId })).toHaveLength(1);
  });

  it("a lesson added during the try: the pass waits for it, then the next read issues the certificate", async () => {
    const { db, course, learner, userId, courseId } = await ready();
    const view = await startExam({ db, actor: learner, courseId, now: T0 });
    const added = await addVideoLesson({ db, course });
    await answerTry({ db, actor: learner, view, right: 10, now: T0 + SECOND });
    const passed = await submitExam({ db, actor: learner, input: { courseId, tryId: view.openTry!.id }, now: T0 + 2 * SECOND });
    expect(passed).toMatchObject({ status: "passed", certificate: null, certificatePending: "finish_lessons", lessonsLeft: 1 });
    expect(await certificatesOf({ db, userId })).toEqual([]);
    const unfinished = await db.select().from(courseProgress).where(and(eq(courseProgress.userId, userId), eq(courseProgress.courseId, course.courseId))).get();
    expect(unfinished?.completedAt).toBeNull();

    await carryOver({ db, actor: learner, input: { lessonIds: [added.id] }, now: T0 + HOUR });
    const later = await getExam({ db, actor: learner, courseId, now: T0 + HOUR });
    expect(later).toMatchObject({ certificatePending: null, certificate: { issuedAt: T0 + HOUR } });
  });

  it("an unverified pass finishes the course at once; a lesson added before the email is verified isn't required", async () => {
    const { db, course, learner, userId, courseId } = await ready({ emailVerified: false });
    const view = await startExam({ db, actor: learner, courseId, now: T0 });
    await answerTry({ db, actor: learner, view, right: 10, now: T0 + SECOND });
    await submitExam({ db, actor: learner, input: { courseId, tryId: view.openTry!.id }, now: T0 + 2 * SECOND });
    const progress = await db.select().from(courseProgress).where(and(eq(courseProgress.userId, userId), eq(courseProgress.courseId, course.courseId))).get();
    expect(progress?.completedAt).toBe(T0 + 2 * SECOND);
    expect(await courseDonePoints({ db, userId })).toEqual([]);

    await addVideoLesson({ db, course });
    const verified = learnerActor({ userId, emailVerified: true });
    const later = await getExam({ db, actor: verified, courseId, now: T0 + HOUR });
    expect(later).toMatchObject({ status: "passed", lessonsLeft: 1, certificatePending: null, certificate: { issuedAt: T0 + HOUR } });
    expect(await certificatesOf({ db, userId })).toHaveLength(1);
    expect(await courseDonePoints({ db, userId })).toHaveLength(1);
  });

  it("a pass closed by the sweep finishes the course at its deadline; a lesson added after it isn't required", async () => {
    const { db, course, learner, userId, courseId } = await ready();
    const view = await startExam({ db, actor: learner, courseId, now: T0 });
    const deadline = view.openTry!.deadlineAt;
    await answerTry({ db, actor: learner, view, right: 8, now: T0 + SECOND });
    await closeExpiredTries({ db, now: deadline + HOUR });
    const progress = await db.select().from(courseProgress).where(and(eq(courseProgress.userId, userId), eq(courseProgress.courseId, course.courseId))).get();
    expect(progress?.completedAt).toBe(deadline);
    expect(await certificatesOf({ db, userId })).toEqual([]);

    await addVideoLesson({ db, course });
    const read = await getExam({ db, actor: learner, courseId, now: deadline + 2 * HOUR });
    expect(read).toMatchObject({ status: "passed", certificatePending: null, certificate: { issuedAt: deadline + 2 * HOUR } });
    expect(await certificatesOf({ db, userId })).toHaveLength(1);
  });

  it("a failed try leaves the course unfinished", async () => {
    const { db, course, learner, userId, courseId } = await ready();
    const view = await startExam({ db, actor: learner, courseId, now: T0 });
    await answerTry({ db, actor: learner, view, right: 3, now: T0 + SECOND });
    await closeExpiredTries({ db, now: view.openTry!.deadlineAt + HOUR });
    const progress = await db.select().from(courseProgress).where(and(eq(courseProgress.userId, userId), eq(courseProgress.courseId, course.courseId))).get();
    expect(progress?.completedAt).toBeNull();
  });

  it("the certificate keeps the course title and name of its day", async () => {
    const { db, course, learner, userId, courseId } = await ready();
    const view = await startExam({ db, actor: learner, courseId, now: T0 });
    await answerTry({ db, actor: learner, view, right: 10, now: T0 + SECOND });
    await submitExam({ db, actor: learner, input: { courseId, tryId: view.openTry!.id }, now: T0 + 2 * SECOND });
    await db.update(courses).set({ title: "Renamed course" }).where(eq(courses.id, course.courseId));
    // The name is locked once the first certificate exists (decision 0029), so a profile edit can't reach it either.
    expect(await errorOf(setCertificateName({ db, userId, name: "Someone Else", now: T0 + HOUR }))).toMatchObject({ code: "CERTIFICATE_NAME_LOCKED" });
    expect(await certificatesOf({ db, userId })).toMatchObject([{ fullName: "Dara Sok", courseTitle: "Intro to SQL" }]);
  });

  it("an unpublished course stays open to a learner who started it", async () => {
    const { db, course, learner, courseId } = await ready();
    await unpublish({ db, courseId: course.courseId });
    expect((await startExam({ db, actor: learner, courseId, now: T0 })).status).toBe("open");
  });

  it("a draft, a missing course, or an unpublished one the learner never started is 404", async () => {
    counter += 1;
    const db = getDb();
    const draft = await buildLearnerCourse({ db, key: `exam-draft-${counter}`, publish: false });
    const { course, learner } = await newExamLearner({ db, key: `exam-gone-${counter}`, userId: `exam-gone-${counter}` });
    await unpublish({ db, courseId: course.courseId });
    for (const courseId of [draft.courseId, course.courseId, "01890000-0000-7000-8000-000000000000"]) {
      expect(await errorOf(getExam({ db, actor: learner, courseId, now: T0 }))).toMatchObject({ code: "COURSE_NOT_FOUND", status: 404 });
      expect(await errorOf(startExam({ db, actor: learner, courseId, now: T0 }))).toMatchObject({ code: "COURSE_NOT_FOUND", status: 404 });
    }
  });

  it("another learner's try: saving is 409 EXAM_TRY_CLOSED and submitting is 404, and nothing changes", async () => {
    const { db, learner, userId, courseId } = await ready();
    const view = await startExam({ db, actor: learner, courseId, now: T0 });
    const tryId = view.openTry!.id;
    const other = await ready();
    const stranger = other.learner;
    expect(await errorOf(saveExamAnswer({ db, actor: stranger, input: { tryId, position: 1, answer: { type: "true_false", value: true } }, now: T0 }))).toMatchObject({ code: "EXAM_TRY_CLOSED" });
    expect(await errorOf(submitExam({ db, actor: stranger, input: { courseId: other.courseId, tryId }, now: T0 }))).toMatchObject({ code: "EXAM_TRY_NOT_FOUND", status: 404 });
    // The owner, with the wrong course: also not found.
    expect(await errorOf(submitExam({ db, actor: learner, input: { courseId: other.courseId, tryId }, now: T0 }))).toMatchObject({ code: "EXAM_TRY_NOT_FOUND" });
    expect(await triesOf({ db, userId })).toMatchObject([{ status: "open" }]);
    const answers = await db.select({ n: sql<number>`count(*)` }).from(examTryQuestions).where(and(eq(examTryQuestions.tryId, tryId), sql`${examTryQuestions.answerJson} is not null`)).get();
    expect(answers?.n).toBe(0);
  });

  it("the author's preview shows the exam page and takes no tries", async () => {
    const { db, courseId } = await ready();
    expect(await getExam({ db, actor: AUTHOR, courseId, now: T0 })).toMatchObject({ status: "preview", questionsPerTry: 10, openTry: null });
    expect(await errorOf(startExam({ db, actor: AUTHOR, courseId, now: T0 }))).toMatchObject({ code: "EXAM_PREVIEW", status: 403 });
  });

  it("a pool smaller than a try is 409 EXAM_NOT_READY and starts nothing", async () => {
    const { db, course, learner, userId, courseId } = await ready();
    // Publishing and the pool guards prevent this; written straight to the table to reach the service check.
    await db.update(courses).set({ examQuestionsPerTry: 30 }).where(eq(courses.id, course.courseId));
    expect(await errorOf(startExam({ db, actor: learner, courseId, now: T0 }))).toMatchObject({ code: "EXAM_NOT_READY", status: 409 });
    expect(await triesOf({ db, userId })).toEqual([]);
  });

  it("a lesson's text edit after the pass keeps the certificate", async () => {
    const { db, course, learner, userId, courseId } = await ready();
    const view = await startExam({ db, actor: learner, courseId, now: T0 });
    await answerTry({ db, actor: learner, view, right: 10, now: T0 + SECOND });
    await submitExam({ db, actor: learner, input: { courseId, tryId: view.openTry!.id }, now: T0 + 2 * SECOND });
    await changeLiveCourse({
      db,
      courseId: course.courseId,
      change: async () => {
      const lesson = await getLesson({ db, actorId: "author-1", id: course.videoId });
      await updateLesson({ ...authorContext(db), files: createMemoryFileStore().store, input: { id: lesson.id, expectedVersion: lesson.version, title: "Welcome again", durationSeconds: 300, video: { source: "youtube", ref: "dQw4w9WgXcQ" } } });
    },
    });
    expect((await getExam({ db, actor: learner, courseId, now: T0 + HOUR })).certificate).not.toBeNull();
    expect(await certificatesOf({ db, userId })).toHaveLength(1);
  });

  it("verifying issues the certificate that waited for it, with 100 points and no streak day; run twice issues one", async () => {
    const { db, learner, userId, courseId } = await ready({ emailVerified: false });
    const view = await startExam({ db, actor: learner, courseId, now: T0 });
    await answerTry({ db, actor: learner, view, right: 10, now: T0 + SECOND });
    await submitExam({ db, actor: learner, input: { courseId, tryId: view.openTry!.id }, now: T0 + 2 * SECOND });
    expect(await certificatesOf({ db, userId })).toEqual([]);

    const verified = learnerActor({ userId, emailVerified: true });
    const nextDay = T0 + 24 * HOUR;
    await Promise.all([issueWaitingCertificates({ db, actor: verified, now: nextDay }), issueWaitingCertificates({ db, actor: verified, now: nextDay })]);
    expect(await issueWaitingCertificates({ db, actor: verified, now: nextDay + SECOND })).toEqual({ issued: 0 });

    expect(await certificatesOf({ db, userId })).toHaveLength(1);
    expect(await courseDonePoints({ db, userId })).toEqual([{ points: 100, itemKey: expect.any(String) }]);
    expect(await streakDaysOf({ db, userId })).toEqual([]);
    const stats = await db.select().from(learnerStats).where(eq(learnerStats.userId, userId)).get();
    expect(stats).toMatchObject({ totalPoints: 100, currentStreak: 0, lastActiveDate: null });
    expect(await getExam({ db, actor: verified, courseId, now: nextDay })).toMatchObject({ status: "passed", certificatePending: null, certificate: { issuedAt: nextDay } });
  });

  it("verifying leaves a pass that still misses a lesson waiting, and does nothing for a learner with no pass", async () => {
    const { db, course, learner, userId, courseId } = await ready({ emailVerified: false });
    const view = await startExam({ db, actor: learner, courseId, now: T0 });
    await addVideoLesson({ db, course });
    await answerTry({ db, actor: learner, view, right: 10, now: T0 + SECOND });
    await submitExam({ db, actor: learner, input: { courseId, tryId: view.openTry!.id }, now: T0 + 2 * SECOND });

    expect(await issueWaitingCertificates({ db, actor: learnerActor({ userId, emailVerified: true }), now: T0 + HOUR })).toEqual({ issued: 0 });
    expect(await certificatesOf({ db, userId })).toEqual([]);
    const fresh = await ready({ emailVerified: false });
    expect(await issueWaitingCertificates({ db, actor: learnerActor({ userId: fresh.userId, emailVerified: true }), now: T0 + HOUR })).toEqual({ issued: 0 });
  });

  it("a certificate issued on a later day's read (the sweep closed the pass) pays no streak day for that day", async () => {
    const { db, learner, userId, courseId } = await ready();
    const view = await startExam({ db, actor: learner, courseId, now: T0 });
    await answerTry({ db, actor: learner, view, right: 8, now: T0 + SECOND });
    await closeExpiredTries({ db, now: view.openTry!.deadlineAt + HOUR });
    const before = await streakDaysOf({ db, userId });
    await getExam({ db, actor: learner, courseId, now: T0 + 24 * HOUR });
    expect(await certificatesOf({ db, userId })).toHaveLength(1);
    expect(await courseDonePoints({ db, userId })).toHaveLength(1);
    expect(await streakDaysOf({ db, userId })).toEqual(before);
  });

  it("a pass closed by a later day's read after its deadline pays no streak day for that day", async () => {
    const { db, learner, userId, courseId } = await ready();
    const view = await startExam({ db, actor: learner, courseId, now: T0 });
    await answerTry({ db, actor: learner, view, right: 9, now: T0 + SECOND });
    const before = await streakDaysOf({ db, userId });
    const read = await getExam({ db, actor: learner, courseId, now: T0 + 24 * HOUR });
    expect(read).toMatchObject({ status: "passed", lastTry: { closedBy: "deadline" }, certificate: { issuedAt: T0 + 24 * HOUR } });
    expect(await courseDonePoints({ db, userId })).toHaveLength(1);
    expect(await streakDaysOf({ db, userId })).toEqual(before);
  });
}
