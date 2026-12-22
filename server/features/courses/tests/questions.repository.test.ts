import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { courses } from "#server/db/schema/courses";
import { LIVE_CONTENT } from "#server/features/courses/content-target";
import { createAuthorTestDb } from "#server/testing/db";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { Db, Statement } from "#server/utils/db";
import { publishCourseStatement, unpublishCourseStatement, updateCourseStatement } from "#server/features/courses/courses.repository";
import { createLesson } from "#server/features/courses/lessons.service";
import { touchLiveQuizLessonStatement } from "#server/features/courses/lessons.repository";
import {
  deleteQuestionStatement,
  setQuestionOrderStatement,
  softRemoveQuestionStatement,
  updateQuestionStatement,
} from "#server/features/courses/questions.repository";
import { createQuestion } from "#server/features/courses/questions.service";
import { createSection } from "#server/features/courses/sections.service";
import { deleteSectionStatement, softRemoveSectionStatement } from "#server/features/courses/sections.repository";
import { authorContext, buildPublishableCourse, NOW, singleChoice } from "./fixtures";

// The services check every rule before they write, so their tests alone would pass without the rules inside the
// SQL. These run each guarded statement alone, as if a second tab changed the course between the service's read
// and its batch, and expect zero rows (decision 0012).

let db: Db;

beforeEach(async () => {
  ({ db } = await createAuthorTestDb());
});

async function changesNothing(statement: Statement) {
  try {
    await runBatch({ db, steps: [{ statement, expectRows: 1 }] });
  } catch (error) {
    if (isBatchGuardError(error)) return true;
    throw error;
  }
  return false;
}

interface SetStatusOptions {
  courseId: string;
  status: "draft" | "published" | "unpublished";
}

async function setStatus(options: SetStatusOptions) {
  const { courseId, status } = options;
  await db.update(courses).set({ status, publishedAt: NOW }).where(eq(courses.id, courseId));
}

async function versionOf(courseId: string) {
  const row = await db.select({ version: courses.version }).from(courses).where(eq(courses.id, courseId)).get();
  return row?.version ?? 0;
}

const FIELDS = { type: "true_false" as const, prompt: "P", explanation: null, contentJson: "{}", answerKeyJson: "{\"correct\":true}" };

describe("publish guards in SQL", () => {
  it("publish changes no row with 19 pool questions at 10 per try, and one row at 20", async () => {
    const course = await buildPublishableCourse({ db, poolSize: 19 });
    expect(await changesNothing(publishCourseStatement({ db, id: course.courseId, expectedVersion: course.version, now: NOW }))).toBe(true);
    await createQuestion({ ...authorContext(db), input: { pool: "exam", sectionId: course.sectionId, question: singleChoice({
      n: 20,
    }) } });
    expect(await changesNothing(publishCourseStatement({ db, id: course.courseId, expectedVersion: course.version, now: NOW }))).toBe(false);
  });

  it("publish changes no row without a category, without a live lesson, or with an empty quiz lesson", async () => {
    const course = await buildPublishableCourse({ db });
    const publish = async () => changesNothing(publishCourseStatement({ db, id: course.courseId, expectedVersion: await versionOf(course.courseId), now: NOW }));

    await db.update(courses).set({ categoryId: null }).where(eq(courses.id, course.courseId));
    expect(await publish()).toBe(true);
    await db.update(courses).set({ categoryId: course.categoryId }).where(eq(courses.id, course.courseId));

    await db.run(sql`update lessons set removed_at = ${NOW} where course_id = ${course.courseId}`);
    expect(await publish()).toBe(true);
    await db.run(sql`update lessons set removed_at = null where course_id = ${course.courseId}`);

    const quiz = await createLesson({ ...authorContext(db), input: { type: "quiz", sectionId: course.sectionId, title: "Q", durationSeconds: 60 } });
    expect(await publish()).toBe(true);
    await createQuestion({ ...authorContext(db), input: { pool: "lesson", lessonId: quiz.id, question: singleChoice() } });
    expect(await publish()).toBe(false);
  });

  it("publish doesn't count exam questions whose section was removed", async () => {
    const course = await buildPublishableCourse({ db });
    const withSecond = await createSection({ ...authorContext(db), input: { courseId: course.courseId, title: "Second" } });
    await createQuestion({ ...authorContext(db), input: { pool: "exam", sectionId: withSecond.sections[1]!.id, question: singleChoice({
      n: 99,
    }) } });
    // Only the section row is marked removed (by hand), so only the join keeps its 20 questions out.
    await db.run(sql`update sections set removed_at = ${NOW} where id = ${course.sectionId}`);
    expect(await changesNothing(publishCourseStatement({ db, id: course.courseId, expectedVersion: course.version, now: NOW }))).toBe(true);
  });

  it("publish and unpublish only move from the right state", async () => {
    const course = await buildPublishableCourse({ db });
    expect(await changesNothing(unpublishCourseStatement({ db, id: course.courseId, expectedVersion: course.version, now: NOW }))).toBe(true);
    await setStatus({ courseId: course.courseId, status: "published" });
    expect(await changesNothing(publishCourseStatement({ db, id: course.courseId, expectedVersion: course.version, now: NOW }))).toBe(true);
    expect(await changesNothing(unpublishCourseStatement({ db, id: course.courseId, expectedVersion: course.version - 1, now: NOW }))).toBe(true);
    expect(await changesNothing(unpublishCourseStatement({ db, id: course.courseId, expectedVersion: course.version, now: NOW }))).toBe(false);
  });

  it("raising questions per try changes no row once published if the pool is too small; a draft may", async () => {
    const course = await buildPublishableCourse({ db });
    const raise = async () => changesNothing(updateCourseStatement({ db, id: course.courseId, expectedVersion: await versionOf(course.courseId), changes: { examQuestionsPerTry: 11 }, now: NOW }));
    await setStatus({ courseId: course.courseId, status: "published" });
    expect(await raise()).toBe(true);
    await db.update(courses).set({ status: "draft", publishedAt: null }).where(eq(courses.id, course.courseId));
    expect(await raise()).toBe(false);
  });

  it("with the exam off, publish and a higher number per try need no pool (M21)", async () => {
    const course = await buildPublishableCourse({ db, poolSize: 0, examEnabled: false });
    expect(await changesNothing(publishCourseStatement({ db, id: course.courseId, expectedVersion: course.version, now: NOW }))).toBe(false);
    expect(await changesNothing(updateCourseStatement({ db, id: course.courseId, expectedVersion: course.version + 1, changes: { examQuestionsPerTry: 50 }, now: NOW }))).toBe(false);
  });

  it("turning the exam on changes no row once published if the pool is too small; a draft may; off always may (M21)", async () => {
    const course = await buildPublishableCourse({ db, poolSize: 19, examEnabled: false });
    const turn = async (examEnabled: boolean) =>
      changesNothing(updateCourseStatement({ db, id: course.courseId, expectedVersion: await versionOf(course.courseId), changes: { examEnabled }, now: NOW }));
    await setStatus({ courseId: course.courseId, status: "published" });
    expect(await turn(true)).toBe(true);
    // A course that has left draft takes edits only through an update (M23); the live row is added as a draft.
    await setStatus({ courseId: course.courseId, status: "draft" });
    await createQuestion({ ...authorContext(db), input: { pool: "exam", sectionId: course.sectionId, question: singleChoice({
      n: 20,
    }) } });
    await setStatus({ courseId: course.courseId, status: "published" });
    expect(await turn(true)).toBe(false);
    await db.run(sql`update questions set removed_at = ${NOW} where course_id = ${course.courseId}`);
    expect(await turn(false)).toBe(false);
    await db.update(courses).set({ status: "draft", publishedAt: null }).where(eq(courses.id, course.courseId));
    expect(await turn(true)).toBe(false);
  });
});

describe("exam pool guards in SQL", () => {
  it("a remove that breaks a published pool changes no row; with a spare question it does", async () => {
    const course = await buildPublishableCourse({ db });
    await setStatus({ courseId: course.courseId, status: "published" });
    const first = course.questionIds[0]!;
    expect(await changesNothing(deleteQuestionStatement({ target: LIVE_CONTENT, db, id: first, expectedVersion: 1 }))).toBe(true);
    expect(await changesNothing(softRemoveQuestionStatement({ db, id: first, expectedVersion: 1, now: NOW }))).toBe(true);
    expect(await changesNothing(deleteSectionStatement({ target: LIVE_CONTENT, db, id: course.sectionId, expectedVersion: 1 }))).toBe(true);
    expect(await changesNothing(softRemoveSectionStatement({ db, id: course.sectionId, expectedVersion: 1, now: NOW }))).toBe(true);

    await setStatus({ courseId: course.courseId, status: "unpublished" });
    expect(await changesNothing(deleteQuestionStatement({ target: LIVE_CONTENT, db, id: first, expectedVersion: 1 }))).toBe(true);

    await setStatus({ courseId: course.courseId, status: "draft" });
    await createQuestion({ ...authorContext(db), input: { pool: "exam", sectionId: course.sectionId, question: singleChoice({
      n: 21,
    }) } });
    await setStatus({ courseId: course.courseId, status: "unpublished" });
    expect(await changesNothing(softRemoveQuestionStatement({ db, id: first, expectedVersion: 1, now: NOW }))).toBe(false);
  });

  it("with the exam off, a remove that empties a published pool changes its row (M21)", async () => {
    const course = await buildPublishableCourse({ db, examEnabled: false });
    await setStatus({ courseId: course.courseId, status: "published" });
    expect(await changesNothing(softRemoveQuestionStatement({ db, id: course.questionIds[0]!, expectedVersion: 1, now: NOW }))).toBe(false);
    expect(await changesNothing(softRemoveSectionStatement({ db, id: course.sectionId, expectedVersion: 1, now: NOW }))).toBe(false);
  });

  it("a stale version, a removed question or another lesson changes no row", async () => {
    const course = await buildPublishableCourse({ db, poolSize: 1 });
    const id = course.questionIds[0]!;
    expect(await changesNothing(updateQuestionStatement({ target: LIVE_CONTENT, db, id, expectedVersion: 9, fields: FIELDS, now: NOW }))).toBe(true);
    expect(await changesNothing(deleteQuestionStatement({ target: LIVE_CONTENT, db, id, expectedVersion: 9 }))).toBe(true);
    expect(await changesNothing(softRemoveQuestionStatement({ db, id, expectedVersion: 9, now: NOW }))).toBe(true);
    expect(await changesNothing(setQuestionOrderStatement({ target: LIVE_CONTENT, db, id, lessonId: course.videoId, sortOrder: 0 }))).toBe(true);
    expect(await changesNothing(updateQuestionStatement({ target: LIVE_CONTENT, db, id, expectedVersion: 1, fields: FIELDS, now: NOW }))).toBe(false);
    await runBatch({ db, steps: [{ statement: softRemoveQuestionStatement({ db, id, expectedVersion: 2, now: NOW }) }] });
    expect(await changesNothing(updateQuestionStatement({ target: LIVE_CONTENT, db, id, expectedVersion: 3, fields: FIELDS, now: NOW }))).toBe(true);
  });

  it("only a live quiz lesson of the course can be touched for a new question", async () => {
    const course = await buildPublishableCourse({ db, poolSize: 0 });
    const other = await buildPublishableCourse({ db, key: "other", poolSize: 0 });
    expect(await changesNothing(touchLiveQuizLessonStatement({ target: LIVE_CONTENT, db, id: course.videoId, courseId: course.courseId, now: NOW }))).toBe(true);
    const quiz = await createLesson({ ...authorContext(db), input: { type: "quiz", sectionId: course.sectionId, title: "Q", durationSeconds: 60 } });
    expect(await changesNothing(touchLiveQuizLessonStatement({ target: LIVE_CONTENT, db, id: quiz.id, courseId: other.courseId, now: NOW }))).toBe(true);
    expect(await changesNothing(touchLiveQuizLessonStatement({ target: LIVE_CONTENT, db, id: quiz.id, courseId: course.courseId, now: NOW }))).toBe(false);
  });
});
