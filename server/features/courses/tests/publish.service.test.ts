import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { auditEvents } from "#server/db/schema/audit";
import { questions } from "#server/db/schema/courses";
import { createAuthorTestDb } from "#server/testing/db";
import { createMemoryFileStore } from "#server/testing/files";
import type { Db } from "#server/utils/db";
import { getPublicCourse } from "#server/features/courses/catalog.service";
import { createCourse, getCourseView, publishCourse, unpublishCourse, updateCourse } from "#server/features/courses/courses.service";
import { createLesson, getLesson, removeLesson, updateLesson } from "#server/features/courses/lessons.service";
import { createQuestion, removeQuestion } from "#server/features/courses/questions.service";
import { createSection, removeSection } from "#server/features/courses/sections.service";
import { publishCourseUpdate, startCourseUpdate } from "#server/features/courses/course-updates.service";
import { authorContext, buildPublishableCourse, changeLiveCourse, errorOf, NOW, singleChoice } from "./fixtures";

// Publishing (plan M5): the publish rules, the one-way states, the exam pool minimum while published, and renaming a
// published course or lesson (no slug lock since decision 0054: addresses use ids).

let db: Db;

beforeEach(async () => {
  ({ db } = await createAuthorTestDb());
});

async function detailsOf(courseId: string) {
  const view = await getCourseView({ db, actorId: "author-1", id: courseId });
  const { id, version, title, summary, description, categoryId, examQuestionsPerTry } = view;
  return { id, expectedVersion: version, title, summary, description, categoryId, examQuestionsPerTry };
}

describe("publish rules", () => {
  it("refuses a pool of 19 questions at 10 per try, and publishes at 20", async () => {
    const context = authorContext(db);
    const course = await buildPublishableCourse({ db, poolSize: 19 });
    const before = await getCourseView({ db, actorId: "author-1", id: course.courseId });
    expect(before).toMatchObject({ examPoolSize: 19, examPoolMinimum: 20, publishProblems: ["EXAM_POOL_TOO_SMALL"] });

    const refused = await errorOf(publishCourse({ ...context, input: { id: course.courseId, expectedVersion: course.version } }));
    expect(refused).toMatchObject({ code: "COURSE_NOT_READY", status: 409, data: { problems: ["EXAM_POOL_TOO_SMALL"] } });

    await createQuestion({ ...context, input: { pool: "exam", sectionId: course.sectionId, question: singleChoice({ n: 20 }) } });
    const { version } = await getCourseView({ db, actorId: "author-1", id: course.courseId });
    const published = await publishCourse({ ...context, input: { id: course.courseId, expectedVersion: version } });
    expect(published).toMatchObject({ status: "published", publishedAt: NOW, publishProblems: [] });
    const [event] = await db.select().from(auditEvents).where(eq(auditEvents.action, "course.publish")).all();
    expect(JSON.parse(event!.metadataJson)).toEqual({ firstPublish: true });
  });

  it("names every problem of an empty draft; a new course starts with the exam off (M21)", async () => {
    const context = authorContext(db);
    const course = await createCourse({ ...context, input: { title: "Empty" } });
    expect(course).toMatchObject({ examEnabled: false, publishProblems: ["CATEGORY_MISSING", "NO_LESSONS"] });
    const on = await updateCourse({
      ...context,
      input: { id: course.id, expectedVersion: course.version, title: course.title, summary: "", description: "", categoryId: null, examEnabled: true },
    });
    expect(on).toMatchObject({ examEnabled: true, publishProblems: ["CATEGORY_MISSING", "NO_LESSONS", "EXAM_POOL_TOO_SMALL"] });
    const refused = await errorOf(publishCourse({ ...context, input: { id: course.id, expectedVersion: on.version } }));
    expect(refused).toMatchObject({ code: "COURSE_NOT_READY", data: { problems: ["CATEGORY_MISSING", "NO_LESSONS", "EXAM_POOL_TOO_SMALL"] } });
  });

  it("publishes a course with the exam off and no exam questions (M21)", async () => {
    const context = authorContext(db);
    const course = await buildPublishableCourse({ db, poolSize: 0, examEnabled: false });
    expect(await getCourseView({ db, actorId: "author-1", id: course.courseId })).toMatchObject({ examEnabled: false, examPoolSize: 0, publishProblems: [] });
    const published = await publishCourse({ ...context, input: { id: course.courseId, expectedVersion: course.version } });
    expect(published).toMatchObject({ status: "published", examEnabled: false });
  });

  it("a quiz lesson without questions blocks publishing until it has one", async () => {
    const context = authorContext(db);
    const course = await buildPublishableCourse({ db });
    const quiz = await createLesson({ ...context, input: { type: "quiz", sectionId: course.sectionId, title: "Check", durationSeconds: 120 } });
    const view = await getCourseView({ db, actorId: "author-1", id: course.courseId });
    expect(view.publishProblems).toEqual(["QUIZ_WITHOUT_QUESTIONS"]);
    expect(view.sections[0]?.lessons.find((lesson) => lesson.id === quiz.id)?.questionCount).toBe(0);
    expect(await errorOf(publishCourse({ ...context, input: { id: course.courseId, expectedVersion: view.version } }))).toMatchObject({ code: "COURSE_NOT_READY" });

    await createQuestion({ ...context, input: { pool: "lesson", lessonId: quiz.id, question: singleChoice({ n: 1, explanation: "Because." }) } });
    const ready = await getCourseView({ db, actorId: "author-1", id: course.courseId });
    expect(ready.publishProblems).toEqual([]);
    expect(ready.sections[0]?.lessons.find((lesson) => lesson.id === quiz.id)?.questionCount).toBe(1);
  });

  it("exam questions in a removed section don't count toward the pool", async () => {
    const context = authorContext(db);
    const course = await buildPublishableCourse({ db, poolSize: 19 });
    const withSecond = await createSection({ ...context, input: { courseId: course.courseId, title: "Extra" } });
    const extra = withSecond.sections[1]!;
    await createQuestion({ ...context, input: { pool: "exam", sectionId: extra.id, question: singleChoice({ n: 99 }) } });
    expect((await getCourseView({ db, actorId: "author-1", id: course.courseId })).examPoolSize).toBe(20);
    await db.run(sql`update sections set removed_at = ${NOW} where id = ${extra.id}`);
    expect((await getCourseView({ db, actorId: "author-1", id: course.courseId })).examPoolSize).toBe(19);
  });
});

describe("course states", () => {
  it("draft -> published -> unpublished -> published, never back to draft; first publish time kept", async () => {
    const context = authorContext(db);
    const course = await buildPublishableCourse({ db });
    const published = await publishCourse({ ...context, input: { id: course.courseId, expectedVersion: course.version } });
    const unpublished = await unpublishCourse({ ...context, input: { id: course.courseId, expectedVersion: published.version } });
    expect(unpublished.status).toBe("unpublished");

    const later = { ...context, now: NOW + 60_000 };
    const again = await publishCourse({ ...later, input: { id: course.courseId, expectedVersion: unpublished.version } });
    expect(again).toMatchObject({ status: "published", publishedAt: NOW });
    const events = await db.select().from(auditEvents).where(eq(auditEvents.action, "course.publish")).all();
    expect(events.map((event) => JSON.parse(event.metadataJson))).toEqual([{ firstPublish: true }, { firstPublish: false }]);
  });

  it("a wrong state change gives 409 INVALID_STATE", async () => {
    const context = authorContext(db);
    const course = await buildPublishableCourse({ db });
    const draftUnpublish = await errorOf(unpublishCourse({ ...context, input: { id: course.courseId, expectedVersion: course.version } }));
    expect(draftUnpublish).toMatchObject({ code: "INVALID_STATE", status: 409 });

    const published = await publishCourse({ ...context, input: { id: course.courseId, expectedVersion: course.version } });
    const twice = await errorOf(publishCourse({ ...context, input: { id: course.courseId, expectedVersion: published.version } }));
    expect(twice).toMatchObject({ code: "INVALID_STATE", status: 409 });

    const unpublished = await unpublishCourse({ ...context, input: { id: course.courseId, expectedVersion: published.version } });
    const unpublishTwice = await errorOf(unpublishCourse({ ...context, input: { id: course.courseId, expectedVersion: unpublished.version } }));
    expect(unpublishTwice).toMatchObject({ code: "INVALID_STATE" });
  });

  it("a stale version gets 409 VERSION_CONFLICT, and a missing course 404", async () => {
    const context = authorContext(db);
    const course = await buildPublishableCourse({ db });
    const stale = await errorOf(publishCourse({ ...context, input: { id: course.courseId, expectedVersion: course.version - 1 } }));
    expect(stale).toMatchObject({ code: "VERSION_CONFLICT", data: { currentVersion: course.version } });
    const missing = await errorOf(publishCourse({ ...context, input: { id: "0190a000-0000-7000-8000-000000000000", expectedVersion: 1 } }));
    expect(missing).toMatchObject({ code: "COURSE_NOT_FOUND", status: 404 });
  });
});

describe("the exam pool once published (M23: inside an update the rules are free; publishing it checks them)", () => {
  async function startUpdate(courseId: string) {
    const { liveVersion } = await getCourseView({ db, actorId: "author-1", id: courseId });
    return startCourseUpdate({ ...authorContext(db), input: { courseId, expectedVersion: liveVersion } });
  }

  async function publishUpdate(courseId: string) {
    const { version } = await getCourseView({ db, actorId: "author-1", id: courseId });
    return publishCourseUpdate({ ...authorContext(db), input: { courseId, expectedVersion: version } });
  }

  it("an update may shrink the pool and raise the number per try; publishing it is refused until the pool fits", async () => {
    const context = authorContext(db);
    const course = await buildPublishableCourse({ db });
    await publishCourse({ ...context, input: { id: course.courseId, expectedVersion: course.version } });
    await startUpdate(course.courseId);

    await removeQuestion({ ...context, input: { id: course.questionIds[0]!, expectedVersion: 1 } });
    const raised = await updateCourse({ ...context, input: { ...(await detailsOf(course.courseId)), examQuestionsPerTry: 11 } });
    expect(raised).toMatchObject({ examQuestionsPerTry: 11, examPoolSize: 19, publishProblems: ["EXAM_POOL_TOO_SMALL"] });
    expect(await errorOf(publishUpdate(course.courseId))).toMatchObject({ code: "COURSE_NOT_READY", data: { problems: ["EXAM_POOL_TOO_SMALL"] } });
    // The live course is as it was.
    expect(await getPublicCourse({ db, id: course.courseId })).toMatchObject({ title: "Intro to SQL" });
    expect((await db.select().from(questions).where(eq(questions.id, course.questionIds[0]!)).get())?.removedAt).toBeNull();

    for (let n = 21; n <= 23; n += 1) await createQuestion({ ...context, input: { pool: "exam", sectionId: course.sectionId, question: singleChoice({ n }) } });
    const live = await publishUpdate(course.courseId);
    expect(live).toMatchObject({ examQuestionsPerTry: 11, examPoolSize: 22, update: null });
  });

  it("with the exam off, an update publishes with any pool (M21)", async () => {
    const context = authorContext(db);
    const course = await buildPublishableCourse({ db, examEnabled: false });
    await publishCourse({ ...context, input: { id: course.courseId, expectedVersion: course.version } });
    await startUpdate(course.courseId);
    await removeQuestion({ ...context, input: { id: course.questionIds[0]!, expectedVersion: 1 } });
    await updateCourse({ ...context, input: { ...(await detailsOf(course.courseId)), examQuestionsPerTry: 50 } });
    expect(await publishUpdate(course.courseId)).toMatchObject({ examEnabled: false, examQuestionsPerTry: 50, examPoolSize: 19, publishProblems: [] });
  });

  it("turning the exam on in an update needs the pool at publish; off is always allowed", async () => {
    const context = authorContext(db);
    const course = await buildPublishableCourse({ db, poolSize: 19, examEnabled: false });
    await publishCourse({ ...context, input: { id: course.courseId, expectedVersion: course.version } });
    await startUpdate(course.courseId);
    const on = await updateCourse({ ...context, input: { ...(await detailsOf(course.courseId)), examEnabled: true } });
    expect(on).toMatchObject({ examEnabled: true, publishProblems: ["EXAM_POOL_TOO_SMALL"] });
    const events = await db.select().from(auditEvents).where(eq(auditEvents.action, "course.update")).all();
    expect(events.map((event) => JSON.parse(event.metadataJson))).toContainEqual({ examEnabled: true, update: true });
    expect(await errorOf(publishUpdate(course.courseId))).toMatchObject({ code: "COURSE_NOT_READY" });

    await createQuestion({ ...context, input: { pool: "exam", sectionId: course.sectionId, question: singleChoice({ n: 20 }) } });
    expect(await publishUpdate(course.courseId)).toMatchObject({ examEnabled: true, examPoolSize: 20 });

    await startUpdate(course.courseId);
    await updateCourse({ ...context, input: { ...(await detailsOf(course.courseId)), examEnabled: false } });
    expect(await publishUpdate(course.courseId)).toMatchObject({ examEnabled: false });

    const draft = await createCourse({ ...context, input: { title: "Draft" } });
    const draftOn = await updateCourse({
      ...context,
      input: { id: draft.id, expectedVersion: draft.version, title: "Draft", summary: "", description: "", categoryId: null, examEnabled: true },
    });
    expect(draftOn.examEnabled).toBe(true);
  });

  it("a lesson or section removed in an update is soft-removed at publish with its questions", async () => {
    const context = authorContext(db);
    const course = await buildPublishableCourse({ db, poolSize: 20 });
    const quiz = await createLesson({ ...context, input: { type: "quiz", sectionId: course.sectionId, title: "Check", durationSeconds: 60 } });
    await createQuestion({ ...context, input: { pool: "lesson", lessonId: quiz.id, question: singleChoice({ n: 1 }) } });
    const other = await createSection({ ...context, input: { courseId: course.courseId, title: "Later" } });
    const later = other.sections[1]!;
    await createLesson({ ...context, input: { type: "video", sectionId: later.id, title: "More", durationSeconds: 60, video: { source: "youtube", ref: "dQw4w9WgXcQ" } } });
    await createQuestion({ ...context, input: { pool: "exam", sectionId: later.id, question: singleChoice({ n: 30 }) } });
    const view = await getCourseView({ db, actorId: "author-1", id: course.courseId });
    await publishCourse({ ...context, input: { id: course.courseId, expectedVersion: view.version } });

    await startUpdate(course.courseId);
    await removeLesson({ ...context, input: { id: quiz.id, expectedVersion: 1 } });
    await removeSection({ ...context, input: { id: later.id, expectedVersion: 1 } });
    await publishUpdate(course.courseId);

    const lessonQuestions = await db.select().from(questions).where(eq(questions.lessonId, quiz.id)).all();
    expect(lessonQuestions.map((row) => row.removedAt)).toEqual([NOW]);
    const examQuestions = await db.select().from(questions).where(eq(questions.sectionId, later.id)).all();
    expect(examQuestions.map((row) => row.removedAt)).toEqual([NOW]);
  });
});

describe("renaming once public (decision 0054; through an update since M23)", () => {
  const noFiles = createMemoryFileStore().store;

  it("a published course can be renamed, also after an unpublish; its hidden slug follows the title and its id stays", async () => {
    const context = authorContext(db);
    const course = await buildPublishableCourse({ db });
    const published = await publishCourse({ ...context, input: { id: course.courseId, expectedVersion: course.version } });
    expect(published.slug).toBe("intro-to-sql");

    await changeLiveCourse({
      db,
      courseId: course.courseId,
      change: async () => {
      await updateCourse({ ...context, input: { ...(await detailsOf(course.courseId)), title: "Brand new name!" } });
    },
    });
    const renamed = await getCourseView({ db, actorId: "author-1", id: course.courseId });
    expect(renamed).toMatchObject({ id: course.courseId, title: "Brand new name!", slug: "brand-new-name", status: "published", version: published.version + 1 });
    // The public page still answers at the same id.
    expect(await getPublicCourse({ db, id: course.courseId })).toMatchObject({ title: "Brand new name!" });

    const unpublished = await unpublishCourse({ ...context, input: { id: course.courseId, expectedVersion: renamed.version } });
    await changeLiveCourse({
      db,
      courseId: course.courseId,
      change: async () => {
      await updateCourse({ ...context, input: { ...(await detailsOf(course.courseId)), title: "មេរៀន" } });
    },
    });
    expect(await getCourseView({ db, actorId: "author-1", id: course.courseId })).toMatchObject({ title: "មេរៀន", slug: "course", status: "unpublished", version: unpublished.version + 1 });
  });

  it("a rename with a stale expectedVersion still gets 409 VERSION_CONFLICT and saves nothing", async () => {
    const context = authorContext(db);
    const course = await buildPublishableCourse({ db });
    const published = await publishCourse({ ...context, input: { id: course.courseId, expectedVersion: course.version } });
    const started = await startCourseUpdate({ ...context, input: { courseId: course.courseId, expectedVersion: published.version } });
    const stale = { ...(await detailsOf(course.courseId)), expectedVersion: started.version - 1, title: "Too late" };
    expect(await errorOf(updateCourse({ ...context, input: stale }))).toMatchObject({ code: "VERSION_CONFLICT", status: 409 });
    expect(await getCourseView({ db, actorId: "author-1", id: course.courseId })).toMatchObject({ title: published.title, version: started.version });
  });

  it("a lesson of a published course can be renamed; a stale rename gets 409", async () => {
    const context = authorContext(db);
    const course = await buildPublishableCourse({ db });
    await publishCourse({ ...context, input: { id: course.courseId, expectedVersion: course.version } });
    const before = await getLesson({ db, actorId: "author-1", id: course.documentId });
    const input = { id: before.id, expectedVersion: before.version, title: "Reading, renamed", durationSeconds: before.durationSeconds };
    await changeLiveCourse({
      db,
      courseId: course.courseId,
      change: async () => {
      const renamed = await updateLesson({ ...context, files: noFiles, input });
      expect(renamed).toMatchObject({ id: before.id, title: "Reading, renamed", slug: "reading-renamed", version: before.version + 1 });
      expect(await errorOf(updateLesson({ ...context, files: noFiles, input: { ...input, title: "Stale" } }))).toMatchObject({ code: "VERSION_CONFLICT", status: 409 });
    },
    });
    // Published with the same id and the version one on (the update's edit), as the learner sees it.
    expect(await getLesson({ db, actorId: "author-1", id: before.id })).toMatchObject({ title: "Reading, renamed", version: before.version + 1 });
  });
});
