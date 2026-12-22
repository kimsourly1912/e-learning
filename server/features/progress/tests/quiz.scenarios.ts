// The lesson quiz tests, written once and run on SQLite (quiz.service.test.ts) and on local D1 (quiz.d1.test.ts):
// the try, the completion upsert and the points steps share one batch, and two racing passes must pay once on both
// drivers. Every test uses its own course slug and user ids, so one database can hold them all.
import { and, eq } from "drizzle-orm";
import { expect, it } from "vitest";
import { pointEvents, userBadges } from "#server/db/schema/points";
import { courseProgress, lessonProgress, quizAttempts } from "#server/db/schema/progress";
import { getLessonQuiz, removeQuestion, updateQuestion } from "#server/features/courses/questions.service";
import { authorContext, changeLiveCourse, singleChoice } from "#server/features/courses/tests/fixtures";
import { openLesson } from "#server/features/progress/progress.service";
import { getQuiz, submitQuiz } from "#server/features/progress/quiz.service";
import type { Db } from "#server/utils/db";
import { addAllTypesQuiz, addEmptyQuiz, ALL_TYPE_QUESTIONS, AUTHOR, buildLearnerCourse, errorOf, newLearner, NEXT_DAY, removeLessonAsAuthor, T0, unpublish, VISITOR } from "./fixtures";
import { quizAnswers } from "./quiz-answers";
import { createMemoryFileStore } from "#server/testing/files";

const SECOND = 1000;

interface LedgerOfOptions {
  db: Db;
  userId: string;
}

async function ledgerOf(options: LedgerOfOptions) {
  const { db, userId } = options;
  return db
    .select({ reason: pointEvents.reason, itemKey: pointEvents.itemKey, points: pointEvents.points })
    .from(pointEvents)
    .where(eq(pointEvents.userId, userId))
    .all();
}

interface AttemptsOfOptions {
  db: Db;
  userId: string;
}

async function attemptsOf(options: AttemptsOfOptions) {
  const { db, userId } = options;
  return db
    .select({ correctCount: quizAttempts.correctCount, questionCount: quizAttempts.questionCount, scorePercent: quizAttempts.scorePercent, passed: quizAttempts.passed })
    .from(quizAttempts)
    .where(eq(quizAttempts.userId, userId))
    .orderBy(quizAttempts.createdAt)
    .all();
}

interface LessonRowOptions {
  db: Db;
  userId: string;
  lessonId: string;
}

async function lessonRow(options: LessonRowOptions) {
  const { db, userId, lessonId } = options;
  return db.select().from(lessonProgress).where(and(eq(lessonProgress.userId, userId), eq(lessonProgress.lessonId, lessonId))).get();
}

export function defineQuizTests(getDb: () => Db) {
  let counter = 0;
  async function setup(options: { publish?: boolean } = {}) {
    counter += 1;
    const db = getDb();
    const course = await buildLearnerCourse({ db, key: `quiz-course-${counter}`, publish: options.publish });
    const quizId = await addAllTypesQuiz({ db, sectionId: course.sectionId });
    const userId = `quiz-learner-${counter}`;
    const learner = await newLearner({ db, id: userId });
    return { db, course, quizId, learner, userId };
  }

  it("fails, then passes a quiz with all six types: the lesson ticks and pays 20 points once", async () => {
    const { db, course, quizId, learner, userId } = await setup();
    const quiz = await getQuiz({ db, actor: learner, lessonId: quizId });
    expect(quiz.questions.map((question) => question.type)).toEqual(ALL_TYPE_QUESTIONS.map((question) => question.type));
    expect(quiz.completed).toBe(false);

    // Partly right multi-select, matching and ordering are wrong: 3 of 6 is 50%.
    const failed = await submitQuiz({ db, actor: learner, input: { lessonId: quizId, answers: await quizAnswers({ db, lessonId: quizId, wrong: [1, 4, 5] }) }, now: T0 });
    expect(failed).toMatchObject({ passed: false, scorePercent: 50, correctCount: 3, questionCount: 6, completed: false, saved: true });
    expect(failed.results.map((result) => result.correct)).toEqual([true, false, true, true, false, false]);
    // Every explanation comes back after the try, right or wrong; never the correct answer.
    expect(failed.results.map((result) => result.explanation)).toEqual(ALL_TYPE_QUESTIONS.map((question) => question.explanation));
    expect(Object.keys(failed.results[1]!).sort()).toEqual(["correct", "explanation", "questionId"]);
    expect(await lessonRow({ db, userId, lessonId: quizId })).toBeUndefined();
    expect(await ledgerOf({ db, userId })).toEqual([]);

    const passed = await submitQuiz({ db, actor: learner, input: { lessonId: quizId, answers: await quizAnswers({ db, lessonId: quizId }) }, now: T0 + SECOND });
    expect(passed).toMatchObject({ passed: true, scorePercent: 100, completed: true, saved: true });
    expect(await lessonRow({ db, userId, lessonId: quizId })).toMatchObject({ completedVia: "quiz", completedAt: T0 + SECOND });
    expect(await ledgerOf({ db, userId })).toEqual([
      { reason: "quiz_first_pass", itemKey: quizId, points: 20 },
      { reason: "streak_day", itemKey: "2026-12-11", points: 5 },
    ]);
    // A passed quiz lesson counts for the "first lesson" badge (owner's decision, Dec 11).
    expect(await db.select({ badge: userBadges.badge }).from(userBadges).where(eq(userBadges.userId, userId)).all()).toEqual([{ badge: "first_lesson" }]);

    // The lesson ticks in the player.
    const page = await openLesson({ files: createMemoryFileStore().store, db, actor: learner, courseId: course.courseId, lessonId: quizId, now: T0 + 2 * SECOND });
    expect(page.lesson.completed).toBe(true);
    expect(page.sections[0]!.lessons.find((lesson) => lesson.id === quizId)?.completed).toBe(true);
    expect((await getQuiz({ db, actor: learner, lessonId: quizId })).completed).toBe(true);
    expect(await attemptsOf({ db, userId })).toEqual([
      { correctCount: 3, questionCount: 6, scorePercent: 50, passed: false },
      { correctCount: 6, questionCount: 6, scorePercent: 100, passed: true },
    ]);
  });

  it("a second pass, on another day too, saves its try and pays nothing", async () => {
    const { db, quizId, learner, userId } = await setup();
    const answers = await quizAnswers({ db, lessonId: quizId });
    await submitQuiz({ db, actor: learner, input: { lessonId: quizId, answers }, now: T0 });
    // A fail after the pass never un-ticks the lesson.
    const failed = await submitQuiz({ db, actor: learner, input: { lessonId: quizId, answers: await quizAnswers({ db, lessonId: quizId, blank: [0, 1, 2, 3] }) }, now: T0 + SECOND });
    expect(failed).toMatchObject({ passed: false, completed: true });
    const again = await submitQuiz({ db, actor: learner, input: { lessonId: quizId, answers }, now: NEXT_DAY });
    expect(again).toMatchObject({ passed: true, completed: true });
    // No second quiz_first_pass, and re-passing a known quiz is no streak day (data-model "Streak action").
    expect(await ledgerOf({ db, userId })).toEqual([
      { reason: "quiz_first_pass", itemKey: quizId, points: 20 },
      { reason: "streak_day", itemKey: "2026-12-11", points: 5 },
    ]);
    expect(await lessonRow({ db, userId, lessonId: quizId })).toMatchObject({ completedVia: "quiz", completedAt: T0 });
    expect((await attemptsOf({ db, userId })).length).toBe(3);
  });

  it("a double submit of a first pass pays once", async () => {
    const { db, quizId, learner, userId } = await setup();
    const answers = await quizAnswers({ db, lessonId: quizId });
    const results = await Promise.all([
      submitQuiz({ db, actor: learner, input: { lessonId: quizId, answers }, now: T0 }),
      submitQuiz({ db, actor: learner, input: { lessonId: quizId, answers }, now: T0 }),
    ]);
    expect(results.map((result) => [result.passed, result.completed])).toEqual([[true, true], [true, true]]);
    expect(await ledgerOf({ db, userId })).toEqual([
      { reason: "quiz_first_pass", itemKey: quizId, points: 20 },
      { reason: "streak_day", itemKey: "2026-12-11", points: 5 },
    ]);
    // Both tries are kept; they were both sent.
    expect((await attemptsOf({ db, userId })).length).toBe(2);
  });

  it("blanks count as wrong", async () => {
    const { db, quizId, learner } = await setup();
    // 4 of 6 is 66%: a fail. 5 of 6 is 83%: a pass.
    const four = await submitQuiz({ db, actor: learner, input: { lessonId: quizId, answers: await quizAnswers({ db, lessonId: quizId, blank: [2, 3] }) }, now: T0 });
    expect(four).toMatchObject({ passed: false, scorePercent: 66, correctCount: 4 });
    const five = await submitQuiz({ db, actor: learner, input: { lessonId: quizId, answers: await quizAnswers({ db, lessonId: quizId, blank: [5] }) }, now: T0 });
    expect(five).toMatchObject({ passed: true, scorePercent: 83, correctCount: 5 });
  });

  it("a quiz edited after it was read is 409 QUIZ_CHANGED and saves nothing", async () => {
    const { db, course, quizId, learner, userId } = await setup();
    const answers = await quizAnswers({ db, lessonId: quizId });
    const author = authorContext(db);
    const authorQuiz = await getLessonQuiz({ db, actorId: "author-1", lessonId: quizId });

    // An edited question: its version moved on (and its item ids were made again).
    const first = authorQuiz.questions[0]!;
    await changeLiveCourse({
      db,
      courseId: course.courseId,
      change: () => updateQuestion({ ...author, input: { id: first.id, expectedVersion: first.version, question: singleChoice({
      n: 9,
    }) } }),
    });
    expect(await errorOf(submitQuiz({ db, actor: learner, input: { lessonId: quizId, answers }, now: T0 }))).toMatchObject({ code: "QUIZ_CHANGED", status: 409 });

    // A removed question, or answers for only part of the quiz.
    const fresh = await quizAnswers({ db, lessonId: quizId });
    const last = authorQuiz.questions[5]!;
    await changeLiveCourse({
      db,
      courseId: course.courseId,
      change: () => removeQuestion({ ...author, input: { id: last.id, expectedVersion: last.version } }),
    });
    expect(await errorOf(submitQuiz({ db, actor: learner, input: { lessonId: quizId, answers: fresh }, now: T0 }))).toMatchObject({ code: "QUIZ_CHANGED" });
    const current = await quizAnswers({ db, lessonId: quizId });
    expect(await errorOf(submitQuiz({ db, actor: learner, input: { lessonId: quizId, answers: current.slice(1) }, now: T0 }))).toMatchObject({ code: "QUIZ_CHANGED" });
    // An answer for a question of another quiz in place of one of this quiz's.
    const other = await quizAnswers({ db, lessonId: course.quizId });
    expect(await errorOf(submitQuiz({ db, actor: learner, input: { lessonId: quizId, answers: [...current.slice(1), ...other] }, now: T0 }))).toMatchObject({ code: "QUIZ_CHANGED" });

    // Every question answered, plus one of another quiz.
    expect(await errorOf(submitQuiz({ db, actor: learner, input: { lessonId: quizId, answers: [...current, ...other] }, now: T0 }))).toMatchObject({ code: "QUIZ_CHANGED" });

    expect(await attemptsOf({ db, userId })).toEqual([]);
    expect(await submitQuiz({ db, actor: learner, input: { lessonId: quizId, answers: current }, now: T0 })).toMatchObject({ passed: true });
  });

  it("only a visible quiz lesson can be read or taken", async () => {
    const { db, course, quizId, learner, userId } = await setup();
    // A removed quiz lesson (soft-removed: a try points at it) leaves the learner's reach; the try stays.
    const answers = await quizAnswers({ db, lessonId: quizId });
    await submitQuiz({ db, actor: learner, input: { lessonId: quizId, answers: await quizAnswers({ db, lessonId: quizId, blank: [0] }) }, now: T0 });
    await removeLessonAsAuthor({ db, lessonId: quizId });
    expect(await errorOf(getQuiz({ db, actor: learner, lessonId: quizId }))).toMatchObject({ code: "LESSON_NOT_FOUND" });
    expect((await attemptsOf({ db, userId })).length).toBe(1);
    // Not a quiz, a hidden empty quiz (added last: no update publishes while it is there), a missing lesson.
    const emptyQuizId = await addEmptyQuiz({ db, course });
    for (const lessonId of [course.videoId, course.documentId, emptyQuizId, "019b0000-0000-7000-8000-000000000000"]) {
      expect(await errorOf(getQuiz({ db, actor: learner, lessonId }))).toMatchObject({ code: "LESSON_NOT_FOUND", status: 404 });
      expect(await errorOf(submitQuiz({ db, actor: learner, input: { lessonId, answers }, now: T0 }))).toMatchObject({ code: "LESSON_NOT_FOUND" });
    }
  });

  it("refuses a visitor; an unpublished course is open only to learners who started it", async () => {
    const { db, course, quizId, learner, userId } = await setup();
    const answers = await quizAnswers({ db, lessonId: quizId });
    expect(await errorOf(getQuiz({ db, actor: VISITOR, lessonId: quizId }))).toMatchObject({ code: "UNAUTHENTICATED" });
    expect(await errorOf(submitQuiz({ db, actor: VISITOR, input: { lessonId: quizId, answers }, now: T0 }))).toMatchObject({ code: "UNAUTHENTICATED" });

    const stranger = await newLearner({ db, id: `${userId}-stranger` });
    await openLesson({ files: createMemoryFileStore().store, db, actor: learner, courseId: course.courseId, lessonId: quizId, now: T0 });
    await unpublish({ db, courseId: course.courseId });
    expect((await getQuiz({ db, actor: learner, lessonId: quizId })).questions).toHaveLength(6);
    expect(await submitQuiz({ db, actor: learner, input: { lessonId: quizId, answers }, now: T0 })).toMatchObject({ passed: true, saved: true });
    expect(await errorOf(getQuiz({ db, actor: stranger, lessonId: quizId }))).toMatchObject({ code: "LESSON_NOT_FOUND" });
    expect(await errorOf(submitQuiz({ db, actor: stranger, input: { lessonId: quizId, answers }, now: T0 }))).toMatchObject({ code: "LESSON_NOT_FOUND" });
    expect(await attemptsOf({ db, userId: `${userId}-stranger` })).toEqual([]);
  });

  it("a submit starts the course when no lesson was opened first", async () => {
    const { db, course, quizId, learner, userId } = await setup();
    await submitQuiz({ db, actor: learner, input: { lessonId: quizId, answers: await quizAnswers({ db, lessonId: quizId }) }, now: T0 });
    expect(await db.select().from(courseProgress).where(eq(courseProgress.userId, userId)).all()).toEqual([
      { userId, courseId: course.courseId, startedAt: T0, lastLessonId: quizId, lastActivityAt: T0, completedAt: null },
    ]);
  });

  it("the author previews any quiz, drafts too: graded, nothing saved or paid", async () => {
    const { db, quizId } = await setup({ publish: false });
    const authorId = AUTHOR.kind === "user" ? AUTHOR.userId : "";
    expect((await getQuiz({ db, actor: AUTHOR, lessonId: quizId })).questions).toHaveLength(6);
    const result = await submitQuiz({ db, actor: AUTHOR, input: { lessonId: quizId, answers: await quizAnswers({ db, lessonId: quizId }) }, now: T0 });
    expect(result).toMatchObject({ passed: true, completed: false, saved: false });
    expect(await attemptsOf({ db, userId: authorId })).toEqual([]);
    expect(await db.select().from(courseProgress).where(eq(courseProgress.userId, authorId)).all()).toEqual([]);
    expect(await ledgerOf({ db, userId: authorId })).toEqual([]);
  });

  it("a draft quiz is 404 to learners", async () => {
    const { db, quizId, learner } = await setup({ publish: false });
    expect(await errorOf(getQuiz({ db, actor: learner, lessonId: quizId }))).toMatchObject({ code: "LESSON_NOT_FOUND" });
  });

  it("an unverified learner's pass completes the lesson and pays nothing yet", async () => {
    const { db, quizId } = await setup();
    const id = `unverified-quiz-${counter}`;
    const unverified = await newLearner({ db, id, emailVerified: false });
    expect(await submitQuiz({ db, actor: unverified, input: { lessonId: quizId, answers: await quizAnswers({ db, lessonId: quizId }) }, now: T0 })).toMatchObject({ passed: true, completed: true });
    expect(await lessonRow({ db, userId: id, lessonId: quizId })).toMatchObject({ completedVia: "quiz" });
    expect(await ledgerOf({ db, userId: id })).toEqual([]);
  });

  it("only the first pass pays: a pass after verifying, of a quiz passed before, waits for the verify replay (M12)", async () => {
    const { db, quizId } = await setup();
    const id = `late-verify-${counter}`;
    const unverified = await newLearner({ db, id, emailVerified: false });
    const answers = await quizAnswers({ db, lessonId: quizId });
    await submitQuiz({ db, actor: unverified, input: { lessonId: quizId, answers }, now: T0 });
    const verified = { ...unverified, emailVerified: true };
    expect(await submitQuiz({ db, actor: verified, input: { lessonId: quizId, answers }, now: NEXT_DAY })).toMatchObject({ passed: true, completed: true });
    expect(await ledgerOf({ db, userId: id })).toEqual([]);
    expect(await lessonRow({ db, userId: id, lessonId: quizId })).toMatchObject({ completedAt: T0 });
  });

  it("keeps each learner's tries and completion apart", async () => {
    const { db, quizId, learner, userId } = await setup();
    const other = await newLearner({ db, id: `${userId}-other` });
    await submitQuiz({ db, actor: learner, input: { lessonId: quizId, answers: await quizAnswers({ db, lessonId: quizId }) }, now: T0 });
    expect((await getQuiz({ db, actor: other, lessonId: quizId })).completed).toBe(false);
    expect(await attemptsOf({ db, userId: `${userId}-other` })).toEqual([]);
  });
}
