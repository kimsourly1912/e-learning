// The progress tests, written once and run on SQLite (progress.service.test.ts) and on local D1
// (progress.d1.test.ts): the heartbeat's compare-and-set, the upserts with a WHERE on their update and the points
// in the same batch are where the two drivers could differ. Every test uses its own course and user ids, so one
// database can hold them all.
import { and, eq } from "drizzle-orm";
import { expect, it } from "vitest";
import type { Actor } from "#server/auth/actor";
import { pointEvents } from "#server/db/schema/points";
import { courseProgress, lessonProgress } from "#server/db/schema/progress";
import { carryoverStatement } from "#server/features/progress/progress.repository";
import { user } from "#server/db/schema/auth";
import { playerLessonPath, publicLessonPath } from "#shared/utils/lesson-pages";
import { isReplayOwed, LESSON_AWARDS_PER_DAY, pointAwardSteps } from "#server/features/points";
import {
  carryOver,
  completeDocument,
  getMyLearning,
  openLesson,
  payLearningBeforeVerification,
  recordHeartbeat,
} from "#server/features/progress/progress.service";
import { submitQuiz } from "#server/features/progress/quiz.service";
import { runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import {
  AUTHOR,
  addEmptyQuiz,
  buildLearnerCourse,
  errorOf,
  newLearner,
  NEXT_DAY,
  removeLessonAsAuthor,
  learnerActor,
  T0,
  unpublish,
  VISITOR,
} from "./fixtures";
import { quizAnswers } from "./quiz-answers";
import type { BuiltCourse } from "./fixtures";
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

interface LessonRowOptions {
  db: Db;
  userId: string;
  lessonId: string;
}

async function lessonRow(options: LessonRowOptions) {
  const { db, userId, lessonId } = options;
  return db
    .select()
    .from(lessonProgress)
    .where(and(eq(lessonProgress.userId, userId), eq(lessonProgress.lessonId, lessonId)))
    .get();
}

interface ProgressRowsOfOptions {
  db: Db;
  userId: string;
}

async function progressRowsOf(options: ProgressRowsOfOptions) {
  const { db, userId } = options;
  const [courses, lessons] = await Promise.all([
    db.select().from(courseProgress).where(eq(courseProgress.userId, userId)).all(),
    db.select().from(lessonProgress).where(eq(lessonProgress.userId, userId)).all(),
  ]);
  return { courses, lessons };
}

interface BeatOptions {
  db: Db;
  actor: Actor;
  lessonId: string;
  at: number;
  position: number;
}

function beat(options: BeatOptions) {
  const { db, actor, lessonId, at, position } = options;
  return recordHeartbeat({ db, actor, input: { lessonId, positionSeconds: position }, now: at });
}

/** Opens the video, then plays it at 1x with a beat every 20 s until `until` seconds. Returns the last beat's time. */
async function watch(options: { db: Db; actor: Actor; course: BuiltCourse; until: number; start?: number }) {
  const { db, actor, course, until, start = T0 } = options;
  await openLesson({ files: createMemoryFileStore().store, db, actor, courseId: course.courseId, lessonId: course.videoId, now: start });
  let at = start;
  for (let position = 0; position <= until; position += 20) {
    at = start + position * SECOND;
    await beat({ db, actor, lessonId: course.videoId, at, position });
  }
  return at;
}

export function defineProgressTests(getDb: () => Db) {
  let counter = 0;
  async function setup(options: { publish?: boolean } = {}) {
    counter += 1;
    const db = getDb();
    const course = await buildLearnerCourse({ db, key: `progress-course-${counter}`, publish: options.publish });
    const learner = await newLearner({ db, id: `learner-${counter}` });
    return { db, course, learner, userId: `learner-${counter}` };
  }

  it("opening any visible lesson starts the course; a visitor's open writes nothing", async () => {
    const { db, course, learner, userId } = await setup();
    const visitorPage = await openLesson({ files: createMemoryFileStore().store, db, actor: VISITOR, courseId: course.courseId, lessonId: course.documentId, now: T0 });
    expect(visitorPage.mode).toBe("visitor");
    // A visitor reads the document (M16), never the PDF; a quiz still comes back locked with no content.
    expect(visitorPage.lesson).toMatchObject({ locked: false, document: { format: 2, nodes: expect.any(Array) }, hasPdf: false });
    expect(visitorPage.sections.flatMap((section) => section.lessons).map((lesson) => [lesson.type, lesson.needsAccount])).toEqual(
      expect.arrayContaining([["video", false], ["document", false], ["quiz", true]]),
    );
    const visitorQuiz = await openLesson({ files: createMemoryFileStore().store, db, actor: VISITOR, courseId: course.courseId, lessonId: course.quizId, now: T0 });
    expect(visitorQuiz.lesson).toMatchObject({ locked: true, document: null });

    const page = await openLesson({ files: createMemoryFileStore().store, db, actor: learner, courseId: course.courseId, lessonId: course.documentId, now: T0 });
    expect(page.mode).toBe("learner");
    expect(page.lesson.locked).toBe(false);
    // The render tree (rebuilt from the Markdown, as no save stored one here).
    expect(page.lesson.document).toMatchObject({ format: 2, nodes: expect.any(Array) });
    expect((await progressRowsOf({ db, userId })).courses).toEqual([
      { userId, courseId: course.courseId, startedAt: T0, lastLessonId: course.documentId, lastActivityAt: T0, completedAt: null },
    ]);

    // Opening another lesson later keeps the start time and moves "continue" and the activity time forward.
    await openLesson({ files: createMemoryFileStore().store, db, actor: learner, courseId: course.courseId, lessonId: course.videoId, now: T0 + 60 * SECOND });
    // A late request (stamped earlier) never moves the activity time back.
    await openLesson({ files: createMemoryFileStore().store, db, actor: learner, courseId: course.courseId, lessonId: course.videoId, now: T0 + 30 * SECOND });
    expect((await progressRowsOf({ db, userId })).courses[0]).toMatchObject({ startedAt: T0, lastLessonId: course.videoId, lastActivityAt: T0 + 60 * SECOND });
  });

  it("a skip ahead credits only the real time since the last beat (up to 2x), never the jump", async () => {
    const { db, course, learner, userId } = await setup();
    await openLesson({ files: createMemoryFileStore().store, db, actor: learner, courseId: course.courseId, lessonId: course.videoId, now: T0 });
    // First beat: nothing to measure from, so only the 5 s margin, even when the player claims 280 s.
    expect(await beat({ db, actor: learner, lessonId: course.videoId, at: T0, position: 280 })).toMatchObject({ positionSeconds: 5, completed: false });
    // 20 s later the player claims 290 s: credited 2 x 20 + 5 = 45 (the margin counts once per lesson, not per beat).
    expect(await beat({ db, actor: learner, lessonId: course.videoId, at: T0 + 20 * SECOND, position: 290 })).toMatchObject({ positionSeconds: 45 });
    // Seeking back never lowers the credited position.
    expect(await beat({ db, actor: learner, lessonId: course.videoId, at: T0 + 21 * SECOND, position: 10 })).toMatchObject({ positionSeconds: 45 });
    expect(await lessonRow({ db, userId, lessonId: course.videoId })).toMatchObject({ videoPositionSeconds: 45, lastBeatAt: T0 + 21 * SECOND, completedAt: null });
    expect(await ledgerOf({ db, userId })).toEqual([]);
  });

  it("beats sent every 200 ms credit no more than 2x the real time since the first beat", async () => {
    const { db, course, learner, userId } = await setup();
    await openLesson({ files: createMemoryFileStore().store, db, actor: learner, courseId: course.courseId, lessonId: course.videoId, now: T0 });
    // 21 s of beats 200 ms apart, each claiming the end. Without the per-lesson cap each beat would add the 5 s
    // margin and the 300 s video would be done (270 s) after about 11 s.
    let result = await beat({ db, actor: learner, lessonId: course.videoId, at: T0, position: 300 });
    for (let ms = 200; ms <= 21_000; ms += 200) {
      result = await beat({ db, actor: learner, lessonId: course.videoId, at: T0 + ms, position: 300 });
    }
    expect(result).toMatchObject({ positionSeconds: 2 * 21 + 5, completed: false });
    expect((await lessonRow({ db, userId, lessonId: course.videoId }))?.completedAt).toBeNull();
    expect(await ledgerOf({ db, userId })).toEqual([]);
  });

  it("watching at 2x completes the lesson in about half its length", async () => {
    const { db, course, learner, userId } = await setup();
    await openLesson({ files: createMemoryFileStore().store, db, actor: learner, courseId: course.courseId, lessonId: course.videoId, now: T0 });
    let result = await beat({ db, actor: learner, lessonId: course.videoId, at: T0, position: 0 });
    for (let elapsed = 20; !result.completed && elapsed <= 200; elapsed += 20) {
      result = await beat({ db, actor: learner, lessonId: course.videoId, at: T0 + elapsed * SECOND, position: elapsed * 2 });
    }
    // 90% of 300 s is 270 s; at 2x that is reached after 140 s of real time.
    expect(result.completed).toBe(true);
    expect((await lessonRow({ db, userId, lessonId: course.videoId }))?.lastBeatAt).toBe(T0 + 140 * SECOND);
  });

  it("two tabs don't add up: their beats share one clock, and a beat that raced another is refused whole", async () => {
    const { db, course, learner, userId } = await setup();
    await openLesson({ files: createMemoryFileStore().store, db, actor: learner, courseId: course.courseId, lessonId: course.videoId, now: T0 });
    await beat({ db, actor: learner, lessonId: course.videoId, at: T0, position: 0 });
    // Tab A and tab B both play from 0. Tab A beats at 20 s; tab B, one second later, can add only 1 s of real time.
    await beat({ db, actor: learner, lessonId: course.videoId, at: T0 + 20 * SECOND, position: 20 });
    expect(await beat({ db, actor: learner, lessonId: course.videoId, at: T0 + 21 * SECOND, position: 120 })).toMatchObject({ positionSeconds: 27 });

    // Two beats read the same row at once: one wins, the other changes nothing (409 PROGRESS_CHANGED).
    const results = await Promise.allSettled([
      beat({ db, actor: learner, lessonId: course.videoId, at: T0 + 40 * SECOND, position: 47 }),
      beat({ db, actor: learner, lessonId: course.videoId, at: T0 + 40 * SECOND, position: 47 }),
    ]);
    const refused = results.filter((result) => result.status === "rejected");
    expect(refused).toHaveLength(1);
    for (const result of refused) expect((result as PromiseRejectedResult).reason).toMatchObject({ code: "PROGRESS_CHANGED", status: 409 });
    expect((await lessonRow({ db, userId, lessonId: course.videoId }))?.videoPositionSeconds).toBe(47);
  });

  it("completes a video at 90% and pays 5 points once, in the same batch, whatever comes after", async () => {
    const { db, course, learner, userId } = await setup();
    const lastBeat = await watch({ db, actor: learner, course, until: 260 });
    expect((await lessonRow({ db, userId, lessonId: course.videoId }))?.completedAt).toBeNull();
    // 270 s of 300 s: done.
    expect(await beat({ db, actor: learner, lessonId: course.videoId, at: lastBeat + 10 * SECOND, position: 270 })).toMatchObject({ completed: true });
    expect(await lessonRow({ db, userId, lessonId: course.videoId })).toMatchObject({ completedVia: "video", completedAt: lastBeat + 10 * SECOND });

    // More beats, a rewatch on another day and reopening pay nothing more and never change how it was done.
    await beat({ db, actor: learner, lessonId: course.videoId, at: lastBeat + 30 * SECOND, position: 290 });
    await watch({ db, actor: learner, course, until: 280, start: NEXT_DAY });
    expect(await ledgerOf({ db, userId })).toEqual([
      { reason: "lesson_done", itemKey: course.videoId, points: 5 },
      { reason: "streak_day", itemKey: "2026-12-11", points: 5 },
    ]);
    expect(await lessonRow({ db, userId, lessonId: course.videoId })).toMatchObject({ completedVia: "video", completedAt: lastBeat + 10 * SECOND });
  });

  it("a video's last beat after the next lesson opened completes and pays it, and never takes Continue back", async () => {
    const { db, course, learner, userId } = await setup();
    const lastBeat = await watch({ db, actor: learner, course, until: 260 });
    const opened = lastBeat + 10 * SECOND;
    await openLesson({ files: createMemoryFileStore().store, db, actor: learner, courseId: course.courseId, lessonId: course.documentId, now: opened });
    // The player's closing beat, on its way while the reading opened.
    const late = opened + SECOND;
    expect(await beat({ db, actor: learner, lessonId: course.videoId, at: late, position: 270 })).toMatchObject({ completed: true });
    expect((await progressRowsOf({ db, userId })).courses[0]).toMatchObject({ startedAt: T0, lastLessonId: course.documentId, lastActivityAt: late });
    expect(await lessonRow({ db, userId, lessonId: course.videoId })).toMatchObject({ completedVia: "video", completedAt: late });
    await beat({ db, actor: learner, lessonId: course.videoId, at: late + SECOND, position: 272 });
    expect((await ledgerOf({ db, userId })).filter((row) => row.reason === "lesson_done")).toEqual([{ reason: "lesson_done", itemKey: course.videoId, points: 5 }]);
  });

  it("a late Mark as complete or quiz answer never takes Continue back", async () => {
    for (const work of ["document", "quiz"] as const) {
      const { db, course, learner, userId } = await setup();
      const open = (lessonId: string, now: number) => openLesson({ files: createMemoryFileStore().store, db, actor: learner, courseId: course.courseId, lessonId, now });
      await open(work === "document" ? course.documentId : course.quizId, T0);
      // The learner moved on to the video before the answer arrived.
      await open(course.videoId, T0 + SECOND);
      const late = T0 + 2 * SECOND;
      if (work === "document") await completeDocument({ db, actor: learner, lessonId: course.documentId, now: late });
      else await submitQuiz({ db, actor: learner, input: { lessonId: course.quizId, answers: await quizAnswers({ db, lessonId: course.quizId }) }, now: late });
      expect((await progressRowsOf({ db, userId })).courses[0], work).toMatchObject({ lastLessonId: course.videoId, lastActivityAt: late });
    }
  });

  it("the first beat of a course not started yet starts it with that lesson", async () => {
    const { db, course, learner, userId } = await setup();
    await beat({ db, actor: learner, lessonId: course.videoId, at: T0, position: 0 });
    expect((await progressRowsOf({ db, userId })).courses).toMatchObject([{ startedAt: T0, lastLessonId: course.videoId, lastActivityAt: T0 }]);
  });

  it("marks a document complete once and pays once; a double click is answered as done", async () => {
    const { db, course, learner, userId } = await setup();
    await openLesson({ files: createMemoryFileStore().store, db, actor: learner, courseId: course.courseId, lessonId: course.documentId, now: T0 });
    const results = await Promise.all([
      completeDocument({ db, actor: learner, lessonId: course.documentId, now: T0 + SECOND }),
      completeDocument({ db, actor: learner, lessonId: course.documentId, now: T0 + SECOND }),
    ]);
    expect(results).toEqual([{ completed: true, saved: true }, { completed: true, saved: true }]);
    await completeDocument({ db, actor: learner, lessonId: course.documentId, now: NEXT_DAY });
    expect(await ledgerOf({ db, userId })).toEqual([
      { reason: "lesson_done", itemKey: course.documentId, points: 5 },
      { reason: "streak_day", itemKey: "2026-12-11", points: 5 },
    ]);
    expect(await lessonRow({ db, userId, lessonId: course.documentId })).toMatchObject({ completedVia: "document", completedAt: T0 + SECOND });

    // Mark as complete works only on a document; a video is 404, as for a lesson that isn't there.
    expect(await errorOf(completeDocument({ db, actor: learner, lessonId: course.videoId, now: T0 }))).toMatchObject({ code: "LESSON_NOT_FOUND" });
    expect(await errorOf(beat({ db, actor: learner, lessonId: course.documentId, at: T0, position: 0 }))).toMatchObject({ code: "LESSON_NOT_FOUND" });
  });

  it("does not pay for a lesson already done, even when its row has no points (carryover)", async () => {
    const { db, course, learner, userId } = await setup();
    expect(await carryOver({ db, actor: learner, input: { lessonIds: [course.videoId] }, now: T0 })).toEqual({ carriedOver: 1 });
    await watch({ db, actor: learner, course, until: 300 });
    expect(await ledgerOf({ db, userId })).toEqual([]);
    expect(await lessonRow({ db, userId, lessonId: course.videoId })).toMatchObject({ completedVia: "carryover" });
  });

  it("a lesson opened under another course's address is 404 and starts nothing", async () => {
    const { db, course, learner, userId } = await setup();
    counter += 1;
    const other = await buildLearnerCourse({ db, key: `progress-course-${counter}` });
    for (const actor of [learner, VISITOR]) {
      expect(await errorOf(openLesson({ files: createMemoryFileStore().store, db, actor, courseId: course.courseId, lessonId: other.documentId, now: T0 }))).toMatchObject({ code: "LESSON_NOT_FOUND" });
    }
    expect(await progressRowsOf({ db, userId })).toEqual({ courses: [], lessons: [] });
  });

  it("carryover marks visible videos done, starts their course and pays nothing", async () => {
    const { db, course, learner, userId } = await setup();
    // A second published course and an unpublished one the learner never started.
    counter += 1;
    const other = await buildLearnerCourse({ db, key: `progress-course-${counter}` });
    counter += 1;
    const hidden = await buildLearnerCourse({ db, key: `progress-course-${counter}` });
    await unpublish({ db, courseId: hidden.courseId });
    const emptyQuizId = await addEmptyQuiz({ db, course });

    const result = await carryOver({
      db,
      actor: learner,
      input: { lessonIds: [course.videoId, other.videoId, hidden.videoId, course.documentId, course.quizId, emptyQuizId] },
      now: T0,
    });
    // Only the two videos of courses the learner may open; the document, the quizzes and the unpublished course's
    // video are skipped.
    expect(result).toEqual({ carriedOver: 2 });
    const rows = await progressRowsOf({ db, userId });
    expect(rows.courses.map((row) => row.courseId).sort()).toEqual([course.courseId, other.courseId].sort());
    expect(rows.lessons.map((row) => [row.lessonId, row.completedVia]).sort()).toEqual(
      [[course.videoId, "carryover"], [other.videoId, "carryover"]].sort(),
    );
    expect(await ledgerOf({ db, userId })).toEqual([]);

    // Again: nothing new.
    expect(await carryOver({ db, actor: learner, input: { lessonIds: [course.videoId] }, now: T0 + SECOND })).toEqual({ carriedOver: 0 });
  });

  it("carryover never changes how a done lesson was done", async () => {
    const { db, course, learner, userId } = await setup();
    await watch({ db, actor: learner, course, until: 280 });
    // Sent straight to the statement too, as a race would: the update's WHERE keeps the video completion.
    await carryoverStatement({ db, userId, lessons: [{ courseId: course.courseId, lessonId: course.videoId }], now: NEXT_DAY }).run();
    await carryOver({ db, actor: learner, input: { lessonIds: [course.videoId] }, now: NEXT_DAY });
    expect(await lessonRow({ db, userId, lessonId: course.videoId })).toMatchObject({ completedVia: "video", completedAt: T0 + 280 * SECOND });
  });

  it("a removed lesson and an empty quiz are hidden and leave the finish rule", async () => {
    const { db, course, learner } = await setup();
    const page = await openLesson({ files: createMemoryFileStore().store, db, actor: learner, courseId: course.courseId, lessonId: course.videoId, now: T0 });
    expect(page.sections.flatMap((section) => section.lessons.map((lesson) => lesson.id))).toEqual([course.videoId, course.documentId, course.quizId]);
    expect(page.lessonCount).toBe(3);

    await completeDocument({ db, actor: learner, lessonId: course.documentId, now: T0 });
    expect((await openLesson({ files: createMemoryFileStore().store, db, actor: learner, courseId: course.courseId, lessonId: course.documentId, now: T0 })).percentDone).toBe(33);

    // The author removes the video (soft remove: the learner's progress row points at it).
    await openLesson({ files: createMemoryFileStore().store, db, actor: learner, courseId: course.courseId, lessonId: course.videoId, now: T0 });
    await beat({ db, actor: learner, lessonId: course.videoId, at: T0, position: 0 });
    await removeLessonAsAuthor({ db, lessonId: course.videoId });
    const after = await openLesson({ files: createMemoryFileStore().store, db, actor: learner, courseId: course.courseId, lessonId: course.documentId, now: T0 });
    expect(after).toMatchObject({ lessonCount: 2, completedCount: 1, percentDone: 50 });
    expect(await errorOf(openLesson({ files: createMemoryFileStore().store, db, actor: learner, courseId: course.courseId, lessonId: course.videoId, now: T0 }))).toMatchObject({ code: "LESSON_NOT_FOUND" });
    expect(await errorOf(beat({ db, actor: learner, lessonId: course.videoId, at: T0 + 20 * SECOND, position: 20 }))).toMatchObject({ code: "LESSON_NOT_FOUND" });

    // An empty quiz (a course published before M23 may have one) is hidden and leaves the finish rule.
    const emptyQuizId = await addEmptyQuiz({ db, course });
    expect(await openLesson({ files: createMemoryFileStore().store, db, actor: learner, courseId: course.courseId, lessonId: course.documentId, now: T0 }))
      .toMatchObject({ lessonCount: 2, completedCount: 1, percentDone: 50 });
    expect(await errorOf(openLesson({ files: createMemoryFileStore().store, db, actor: learner, courseId: course.courseId, lessonId: emptyQuizId, now: T0 }))).toMatchObject({ code: "LESSON_NOT_FOUND", status: 404 });
  });

  it("an unpublished course stays open to learners who started it, and only to them", async () => {
    const { db, course, learner, userId } = await setup();
    const stranger = await newLearner({ db, id: `${userId}-stranger` });
    await openLesson({ files: createMemoryFileStore().store, db, actor: learner, courseId: course.courseId, lessonId: course.videoId, now: T0 });
    await unpublish({ db, courseId: course.courseId });

    expect((await openLesson({ files: createMemoryFileStore().store, db, actor: learner, courseId: course.courseId, lessonId: course.documentId, now: T0 })).course.status).toBe("unpublished");
    expect(await completeDocument({ db, actor: learner, lessonId: course.documentId, now: T0 })).toEqual({ completed: true, saved: true });
    expect(await beat({ db, actor: learner, lessonId: course.videoId, at: T0, position: 0 })).toMatchObject({ saved: true });

    for (const actor of [stranger, VISITOR]) {
      expect(await errorOf(openLesson({ files: createMemoryFileStore().store, db, actor, courseId: course.courseId, lessonId: course.videoId, now: T0 }))).toMatchObject({ code: "COURSE_NOT_FOUND", status: 404 });
    }
    expect(await errorOf(beat({ db, actor: stranger, lessonId: course.videoId, at: T0, position: 0 }))).toMatchObject({ code: "LESSON_NOT_FOUND" });
    expect(await errorOf(completeDocument({ db, actor: stranger, lessonId: course.documentId, now: T0 }))).toMatchObject({ code: "LESSON_NOT_FOUND" });
    expect((await progressRowsOf({ db, userId: `${userId}-stranger` })).courses).toEqual([]);
  });

  it("a draft is 404 to learners and visitors; the author previews it and nothing is saved or paid", async () => {
    const { db, course, learner } = await setup({ publish: false });
    for (const actor of [learner, VISITOR]) {
      expect(await errorOf(openLesson({ files: createMemoryFileStore().store, db, actor, courseId: course.courseId, lessonId: course.videoId, now: T0 }))).toMatchObject({ code: "COURSE_NOT_FOUND" });
    }
    expect(await errorOf(beat({ db, actor: learner, lessonId: course.videoId, at: T0, position: 0 }))).toMatchObject({ code: "LESSON_NOT_FOUND" });

    const preview = await openLesson({ files: createMemoryFileStore().store, db, actor: AUTHOR, courseId: course.courseId, lessonId: course.documentId, now: T0 });
    expect(preview).toMatchObject({ mode: "preview", lesson: { locked: false } });
    expect(await beat({ db, actor: AUTHOR, lessonId: course.videoId, at: T0, position: 290 })).toEqual({ positionSeconds: 0, completed: false, saved: false });
    expect(await completeDocument({ db, actor: AUTHOR, lessonId: course.documentId, now: T0 })).toEqual({ completed: false, saved: false });
    expect(await carryOver({ db, actor: AUTHOR, input: { lessonIds: [course.videoId] }, now: T0 })).toEqual({ carriedOver: 0 });
    expect(await progressRowsOf({ db, userId: AUTHOR.kind === "user" ? AUTHOR.userId : "" })).toEqual({ courses: [], lessons: [] });
    expect(await getMyLearning({ db, actor: AUTHOR, now: T0 })).toMatchObject({ inProgress: [], finished: [], points: { totalPoints: 0, currentStreak: 0 } });
  });

  it("the author's preview of a published course saves nothing, carryover included", async () => {
    const { db, course } = await setup();
    const preview = await openLesson({ files: createMemoryFileStore().store, db, actor: AUTHOR, courseId: course.courseId, lessonId: course.videoId, now: T0 });
    expect(preview).toMatchObject({ mode: "preview" });
    expect(await beat({ db, actor: AUTHOR, lessonId: course.videoId, at: T0, position: 290 })).toEqual({ positionSeconds: 0, completed: false, saved: false });
    expect(await completeDocument({ db, actor: AUTHOR, lessonId: course.documentId, now: T0 })).toEqual({ completed: false, saved: false });
    expect(await carryOver({ db, actor: AUTHOR, input: { lessonIds: [course.videoId] }, now: T0 })).toEqual({ carriedOver: 0 });
    expect(await progressRowsOf({ db, userId: AUTHOR.kind === "user" ? AUTHOR.userId : "" })).toEqual({ courses: [], lessons: [] });
  });

  it("an unverified learner keeps progress but earns no points", async () => {
    const { db, course } = await setup();
    const unverified = await newLearner({ db, id: `unverified-${counter}`, emailVerified: false });
    await openLesson({ files: createMemoryFileStore().store, db, actor: unverified, courseId: course.courseId, lessonId: course.documentId, now: T0 });
    expect(await completeDocument({ db, actor: unverified, lessonId: course.documentId, now: T0 })).toEqual({ completed: true, saved: true });
    expect(await lessonRow({ db, userId: `unverified-${counter}`, lessonId: course.documentId })).toMatchObject({ completedVia: "document" });
    expect(await ledgerOf({ db, userId: `unverified-${counter}` })).toEqual([]);
  });

  it("keeps each learner's progress apart", async () => {
    const { db, course, learner, userId } = await setup();
    const other = await newLearner({ db, id: `${userId}-other` });
    await openLesson({ files: createMemoryFileStore().store, db, actor: learner, courseId: course.courseId, lessonId: course.documentId, now: T0 });
    await completeDocument({ db, actor: learner, lessonId: course.documentId, now: T0 });

    const theirPage = await openLesson({ files: createMemoryFileStore().store, db, actor: other, courseId: course.courseId, lessonId: course.documentId, now: T0 });
    expect(theirPage).toMatchObject({ completedCount: 0, percentDone: 0, lesson: { completed: false } });
    expect((await getMyLearning({ db, actor: other, now: T0 })).inProgress.map((item) => item.completedCount)).toEqual([0]);
    expect((await getMyLearning({ db, actor: learner, now: T0 })).inProgress.map((item) => item.completedCount)).toEqual([1]);
  });

  it("My learning lists started courses, newest activity first, with percent done and where to continue", async () => {
    const { db, course, learner } = await setup();
    counter += 1;
    const second = await buildLearnerCourse({ db, key: `progress-course-${counter}` });
    await openLesson({ files: createMemoryFileStore().store, db, actor: learner, courseId: course.courseId, lessonId: course.documentId, now: T0 });
    await completeDocument({ db, actor: learner, lessonId: course.documentId, now: T0 + SECOND });
    await openLesson({ files: createMemoryFileStore().store, db, actor: learner, courseId: second.courseId, lessonId: second.videoId, now: T0 + 2 * SECOND });
    await unpublish({ db, courseId: second.courseId });

    const view = await getMyLearning({ db, actor: learner, now: T0 });
    expect(view.finished).toEqual([]);
    expect(view.inProgress).toMatchObject([
      { id: second.courseId, unpublished: true, lessonCount: 3, completedCount: 0, percentDone: 0, continueLessonId: second.videoId },
      { id: course.courseId, unpublished: false, lessonCount: 3, completedCount: 1, percentDone: 33, continueLessonId: course.documentId },
    ]);
    // "Continue" links where the lesson is served: a video in the player, a reading of a published course on its
    // public page (no redirect hop).
    expect(view.inProgress[0]!.continueHref).toBe(playerLessonPath({ courseId: second.courseId, lessonId: second.videoId }));
    expect(view.inProgress[1]!.continueHref).toBe(publicLessonPath({ courseId: course.courseId, lessonId: course.documentId }));

    // The last lesson removed: "continue" goes to the first lesson not done yet.
    await removeLessonAsAuthor({ db, lessonId: second.videoId });
    // A reading of an unpublished course stays in the player.
    expect((await getMyLearning({ db, actor: learner, now: T0 })).inProgress[0]).toMatchObject({
      lessonCount: 2,
      continueLessonId: second.documentId,
      continueHref: playerLessonPath({ courseId: second.courseId, lessonId: second.documentId }),
    });
  });

  it("refuses a visitor on every progress write", async () => {
    const { db, course } = await setup();
    expect(await errorOf(beat({ db, actor: VISITOR, lessonId: course.videoId, at: T0, position: 0 }))).toMatchObject({ code: "UNAUTHENTICATED" });
    expect(await errorOf(completeDocument({ db, actor: VISITOR, lessonId: course.documentId, now: T0 }))).toMatchObject({ code: "UNAUTHENTICATED" });
    expect(await errorOf(carryOver({ db, actor: VISITOR, input: { lessonIds: [course.videoId] }, now: T0 }))).toMatchObject({ code: "UNAUTHENTICATED" });
    expect(await errorOf(getMyLearning({ db, actor: VISITOR, now: T0 }))).toMatchObject({ code: "UNAUTHENTICATED" });
  });

  it("verifying pays earlier lessons at their own values (document and video 5, quiz 20), no carryover, no streak; twice pays once", async () => {
    const { db, course } = await setup();
    counter += 1;
    const other = await buildLearnerCourse({ db, key: `progress-course-${counter}` });
    const userId = `replay-${counter}`;
    const unverified = await newLearner({ db, id: userId, emailVerified: false });
    await carryOver({ db, actor: unverified, input: { lessonIds: [other.videoId] }, now: T0 });
    await watch({ db, actor: unverified, course, until: 280 });
    await completeDocument({ db, actor: unverified, lessonId: course.documentId, now: T0 + 400 * SECOND });
    const answers = await quizAnswers({ db, lessonId: course.quizId });
    expect(await submitQuiz({ db, actor: unverified, input: { lessonId: course.quizId, answers }, now: T0 + 500 * SECOND })).toMatchObject({ passed: true });
    expect(await ledgerOf({ db, userId })).toEqual([]);

    await db.update(user).set({ emailVerified: true }).where(eq(user.id, userId));
    const verified = learnerActor({ userId });
    await payLearningBeforeVerification({ db, actor: verified, now: NEXT_DAY });
    await payLearningBeforeVerification({ db, actor: verified, now: NEXT_DAY + SECOND });

    const ledger = await ledgerOf({ db, userId });
    expect(ledger.map((row) => [row.reason, row.itemKey, row.points]).sort()).toEqual(
      [
        ["lesson_done", course.documentId, 5],
        ["lesson_done", course.videoId, 5],
        ["quiz_first_pass", course.quizId, 20],
      ].sort(),
    );
    expect((await getMyLearning({ db, actor: verified, now: NEXT_DAY })).points).toMatchObject({
      emailVerified: true,
      totalPoints: 30,
      weekPoints: 30,
      currentStreak: 0,
      longestStreak: 0,
      badges: [{ badge: "first_lesson" }],
    });
  });

  it("a replay the verify hook missed is paid on the next My learning read or lesson open, once", async () => {
    const { db, course } = await setup();
    const userId = `replay-missed-${counter}`;
    const unverified = await newLearner({ db, id: userId, emailVerified: false });
    await completeDocument({ db, actor: unverified, lessonId: course.documentId, now: T0 });
    // Verified, but the hook at verification never ran (it failed, or the learner verified before M12).
    await db.update(user).set({ emailVerified: true }).where(eq(user.id, userId));
    const verified = learnerActor({ userId });
    expect(await ledgerOf({ db, userId })).toEqual([]);

    expect((await getMyLearning({ db, actor: verified, now: NEXT_DAY })).points).toMatchObject({ totalPoints: 5 });
    await getMyLearning({ db, actor: verified, now: NEXT_DAY + SECOND });
    await openLesson({ files: createMemoryFileStore().store, db, actor: verified, courseId: course.courseId, lessonId: course.videoId, now: NEXT_DAY + 2 * SECOND });
    expect((await ledgerOf({ db, userId })).map((row) => [row.reason, row.itemKey])).toEqual([["lesson_done", course.documentId]]);

    // A learner with nothing earned before verifying is marked too, so later reads don't run the replay again.
    const other = `replay-nothing-${counter}`;
    await newLearner({ db, id: other, emailVerified: false });
    await db.update(user).set({ emailVerified: true }).where(eq(user.id, other));
    await openLesson({ files: createMemoryFileStore().store, db, actor: learnerActor({ userId: other }), courseId: course.courseId, lessonId: course.videoId, now: NEXT_DAY });
    expect(await isReplayOwed({ db, actor: learnerActor({ userId: other }) })).toBe(false);
  });

  it("the author's account and a learner who is still unverified get nothing from the replay", async () => {
    const { db, course } = await setup();
    const userId = `replay-unverified-${counter}`;
    const unverified = await newLearner({ db, id: userId, emailVerified: false });
    await completeDocument({ db, actor: unverified, lessonId: course.documentId, now: T0 });
    await payLearningBeforeVerification({ db, actor: unverified, now: T0 });
    await payLearningBeforeVerification({ db, actor: AUTHOR, now: T0 });
    expect(await ledgerOf({ db, userId })).toEqual([]);
    expect((await getMyLearning({ db, actor: unverified, now: T0 })).points).toMatchObject({ emailVerified: false, totalPoints: 0 });
  });

  it(`a lesson finished after the day's ${LESSON_AWARDS_PER_DAY} paid lessons counts as done and is never paid, the next day either`, async () => {
    const { db, course, learner, userId } = await setup();
    for (let lesson = 0; lesson < LESSON_AWARDS_PER_DAY; lesson += 1) {
      await runBatch({ db, steps: pointAwardSteps({ db, courseOwnerId: "author-1", actor: learner, reason: "lesson_done", itemKey: `elsewhere-${lesson}`, now: T0 }) });
    }
    await openLesson({ files: createMemoryFileStore().store, db, actor: learner, courseId: course.courseId, lessonId: course.documentId, now: T0 });
    expect(await completeDocument({ db, actor: learner, lessonId: course.documentId, now: T0 + SECOND })).toEqual({ completed: true, saved: true });
    expect(await completeDocument({ db, actor: learner, lessonId: course.documentId, now: NEXT_DAY })).toEqual({ completed: true, saved: true });
    expect(await lessonRow({ db, userId, lessonId: course.documentId })).toMatchObject({ completedVia: "document" });
    expect((await ledgerOf({ db, userId })).map((row) => row.itemKey)).not.toContain(course.documentId);
  });
}
