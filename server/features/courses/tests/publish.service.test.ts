import { eq, sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { auditEvents } from "#server/db/schema/audit";
import { questions } from "#server/db/schema/courses";
import { createTestDb } from "#server/testing/db";
import { createMemoryFileStore } from "#server/testing/files";
import type { Db } from "#server/utils/db";
import { getPublicCourse } from "#server/features/courses/catalog.service";
import { createCourse, getCourseView, publishCourse, unpublishCourse, updateCourse } from "#server/features/courses/courses.service";
import { createLesson, getLesson, removeLesson, updateLesson } from "#server/features/courses/lessons.service";
import { createQuestion, removeQuestion } from "#server/features/courses/questions.service";
import { createSection, removeSection } from "#server/features/courses/sections.service";
import { authorContext, buildPublishableCourse, errorOf, NOW, singleChoice } from "./fixtures";

// Publishing (plan M5): the publish rules, the one-way states, the exam pool minimum while published, and renaming a
// published course or lesson (no slug lock since decision 0054: addresses use ids).

let db: Db;

beforeEach(async () => {
  ({ db } = await createTestDb());
});

async function detailsOf(courseId: string) {
  const view = await getCourseView({ db, id: courseId });
  const { id, version, title, summary, description, categoryId, examQuestionsPerTry } = view;
  return { id, expectedVersion: version, title, summary, description, categoryId, examQuestionsPerTry };
}

describe("publish rules", () => {
  it("refuses a pool of 19 questions at 10 per try, and publishes at 20", async () => {
    const context = authorContext(db);
    const course = await buildPublishableCourse(db, { poolSize: 19 });
    const before = await getCourseView({ db, id: course.courseId });
    expect(before).toMatchObject({ examPoolSize: 19, examPoolMinimum: 20, publishProblems: ["EXAM_POOL_TOO_SMALL"] });

    const refused = await errorOf(publishCourse({ ...context, input: { id: course.courseId, expectedVersion: course.version } }));
    expect(refused).toMatchObject({ code: "COURSE_NOT_READY", status: 409, data: { problems: ["EXAM_POOL_TOO_SMALL"] } });

    await createQuestion({ ...context, input: { pool: "exam", sectionId: course.sectionId, question: singleChoice(20) } });
    const published = await publishCourse({ ...context, input: { id: course.courseId, expectedVersion: course.version } });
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
    const course = await buildPublishableCourse(db, { poolSize: 0, examEnabled: false });
    expect(await getCourseView({ db, id: course.courseId })).toMatchObject({ examEnabled: false, examPoolSize: 0, publishProblems: [] });
    const published = await publishCourse({ ...context, input: { id: course.courseId, expectedVersion: course.version } });
    expect(published).toMatchObject({ status: "published", examEnabled: false });
  });

  it("a quiz lesson without questions blocks publishing until it has one", async () => {
    const context = authorContext(db);
    const course = await buildPublishableCourse(db);
    const quiz = await createLesson({ ...context, input: { type: "quiz", sectionId: course.sectionId, title: "Check", durationSeconds: 120 } });
    const view = await getCourseView({ db, id: course.courseId });
    expect(view.publishProblems).toEqual(["QUIZ_WITHOUT_QUESTIONS"]);
    expect(view.sections[0]?.lessons.find((lesson) => lesson.id === quiz.id)?.questionCount).toBe(0);
    expect(await errorOf(publishCourse({ ...context, input: { id: course.courseId, expectedVersion: view.version } }))).toMatchObject({ code: "COURSE_NOT_READY" });

    await createQuestion({ ...context, input: { pool: "lesson", lessonId: quiz.id, question: singleChoice(1, "Because.") } });
    const ready = await getCourseView({ db, id: course.courseId });
    expect(ready.publishProblems).toEqual([]);
    expect(ready.sections[0]?.lessons.find((lesson) => lesson.id === quiz.id)?.questionCount).toBe(1);
  });

  it("exam questions in a removed section don't count toward the pool", async () => {
    const context = authorContext(db);
    const course = await buildPublishableCourse(db, { poolSize: 19 });
    const withSecond = await createSection({ ...context, input: { courseId: course.courseId, title: "Extra" } });
    const extra = withSecond.sections[1]!;
    await createQuestion({ ...context, input: { pool: "exam", sectionId: extra.id, question: singleChoice(99) } });
    expect((await getCourseView({ db, id: course.courseId })).examPoolSize).toBe(20);
    await db.run(sql`update sections set removed_at = ${NOW} where id = ${extra.id}`);
    expect((await getCourseView({ db, id: course.courseId })).examPoolSize).toBe(19);
  });
});

describe("course states", () => {
  it("draft -> published -> unpublished -> published, never back to draft; first publish time kept", async () => {
    const context = authorContext(db);
    const course = await buildPublishableCourse(db);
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
    const course = await buildPublishableCourse(db);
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
    const course = await buildPublishableCourse(db);
    const stale = await errorOf(publishCourse({ ...context, input: { id: course.courseId, expectedVersion: course.version - 1 } }));
    expect(stale).toMatchObject({ code: "VERSION_CONFLICT", data: { currentVersion: course.version } });
    const missing = await errorOf(publishCourse({ ...context, input: { id: "0190a000-0000-7000-8000-000000000000", expectedVersion: 1 } }));
    expect(missing).toMatchObject({ code: "COURSE_NOT_FOUND", status: 404 });
  });
});

describe("the exam pool while published", () => {
  it("a remove that breaks the pool is refused, also once unpublished; a draft may shrink freely", async () => {
    const context = authorContext(db);
    const draft = await buildPublishableCourse(db, { key: "draft-one" });
    await removeQuestion({ ...context, input: { id: draft.questionIds[0]!, expectedVersion: 1 } });

    const course = await buildPublishableCourse(db, { key: "live-one" });
    const published = await publishCourse({ ...context, input: { id: course.courseId, expectedVersion: course.version } });
    const refused = await errorOf(removeQuestion({ ...context, input: { id: course.questionIds[0]!, expectedVersion: 1 } }));
    expect(refused).toMatchObject({ code: "EXAM_POOL_TOO_SMALL", status: 409, data: { size: 20, minimum: 20 } });

    await unpublishCourse({ ...context, input: { id: course.courseId, expectedVersion: published.version } });
    expect(await errorOf(removeQuestion({ ...context, input: { id: course.questionIds[0]!, expectedVersion: 1 } }))).toMatchObject({ code: "EXAM_POOL_TOO_SMALL" });

    // With one spare question, one remove is fine and the next is refused.
    await createQuestion({ ...context, input: { pool: "exam", sectionId: course.sectionId, question: singleChoice(21) } });
    await removeQuestion({ ...context, input: { id: course.questionIds[0]!, expectedVersion: 1 } });
    expect(await errorOf(removeQuestion({ ...context, input: { id: course.questionIds[1]!, expectedVersion: 1 } }))).toMatchObject({ code: "EXAM_POOL_TOO_SMALL" });
  });

  it("removing a section that holds needed exam questions is refused; one without them is fine", async () => {
    const context = authorContext(db);
    const course = await buildPublishableCourse(db);
    const withSecond = await createSection({ ...context, input: { courseId: course.courseId, title: "No exam questions" } });
    const second = withSecond.sections[1]!;
    await createLesson({ ...context, input: { type: "document", sectionId: second.id, title: "Notes", durationSeconds: 60 } });
    const view = await getCourseView({ db, id: course.courseId });
    await publishCourse({ ...context, input: { id: course.courseId, expectedVersion: view.version } });

    const refused = await errorOf(removeSection({ ...context, input: { id: course.sectionId, expectedVersion: 1 } }));
    expect(refused).toMatchObject({ code: "EXAM_POOL_TOO_SMALL", data: { size: 20, minimum: 20 } });
    const afterSecond = await removeSection({ ...context, input: { id: second.id, expectedVersion: 1 } });
    expect(afterSecond.sections.map((section) => section.id)).toEqual([course.sectionId]);
  });

  it("raising the questions per try is refused while the pool is too small for it, unless a draft", async () => {
    const context = authorContext(db);
    const course = await buildPublishableCourse(db);
    // A draft may ask for more than its pool holds; publishing then refuses.
    const raisedDraft = await updateCourse({ ...context, input: { ...(await detailsOf(course.courseId)), examQuestionsPerTry: 11 } });
    expect(raisedDraft).toMatchObject({ examQuestionsPerTry: 11, examPoolMinimum: 22, publishProblems: ["EXAM_POOL_TOO_SMALL"] });
    const lowered = await updateCourse({ ...context, input: { ...(await detailsOf(course.courseId)), examQuestionsPerTry: 10 } });
    await publishCourse({ ...context, input: { id: course.courseId, expectedVersion: lowered.version } });

    const refused = await errorOf(updateCourse({ ...context, input: { ...(await detailsOf(course.courseId)), examQuestionsPerTry: 11 } }));
    expect(refused).toMatchObject({ code: "EXAM_POOL_TOO_SMALL", data: { size: 20, minimum: 22 } });
    // Leaving the number out keeps it.
    const { examQuestionsPerTry: _kept, ...withoutPerTry } = await detailsOf(course.courseId);
    const saved = await updateCourse({ ...context, input: { ...withoutPerTry, title: "Renamed" } });
    expect(saved).toMatchObject({ title: "Renamed", examQuestionsPerTry: 10 });
  });

  it("with the exam off, removes and a higher number per try ignore the pool (M21)", async () => {
    const context = authorContext(db);
    const course = await buildPublishableCourse(db, { examEnabled: false });
    await publishCourse({ ...context, input: { id: course.courseId, expectedVersion: course.version } });
    await removeQuestion({ ...context, input: { id: course.questionIds[0]!, expectedVersion: 1 } });
    const raised = await updateCourse({ ...context, input: { ...(await detailsOf(course.courseId)), examQuestionsPerTry: 50 } });
    expect(raised).toMatchObject({ examEnabled: false, examQuestionsPerTry: 50, examPoolSize: 19, publishProblems: [] });
    const withSecond = await createSection({ ...context, input: { courseId: course.courseId, title: "More" } });
    await createLesson({ ...context, input: { type: "document", sectionId: withSecond.sections[1]!.id, title: "Notes", durationSeconds: 60 } });
    const removed = await removeSection({ ...context, input: { id: course.sectionId, expectedVersion: 1 } });
    expect(removed.examPoolSize).toBe(0);
  });

  it("turning the exam on for a live course needs the pool; a draft may turn it on, and off is always allowed (M21)", async () => {
    const context = authorContext(db);
    const course = await buildPublishableCourse(db, { poolSize: 19, examEnabled: false });
    const published = await publishCourse({ ...context, input: { id: course.courseId, expectedVersion: course.version } });
    const refused = await errorOf(updateCourse({ ...context, input: { ...(await detailsOf(course.courseId)), examEnabled: true } }));
    expect(refused).toMatchObject({ code: "EXAM_POOL_TOO_SMALL", status: 409, data: { size: 19, minimum: 20 } });
    expect(await getCourseView({ db, id: course.courseId })).toMatchObject({ examEnabled: false, version: published.version });

    await createQuestion({ ...context, input: { pool: "exam", sectionId: course.sectionId, question: singleChoice(20) } });
    const on = await updateCourse({ ...context, input: { ...(await detailsOf(course.courseId)), examEnabled: true } });
    expect(on).toMatchObject({ examEnabled: true, version: published.version + 1 });
    const events = await db.select().from(auditEvents).where(eq(auditEvents.action, "course.update")).all();
    expect(events.map((event) => JSON.parse(event.metadataJson))).toContainEqual({ examEnabled: true });

    await db.run(sql`update questions set removed_at = ${NOW} where course_id = ${course.courseId}`);
    const off = await updateCourse({ ...context, input: { ...(await detailsOf(course.courseId)), examEnabled: false } });
    expect(off).toMatchObject({ examEnabled: false, examPoolSize: 0 });

    const draft = await createCourse({ ...context, input: { title: "Draft" } });
    const draftOn = await updateCourse({
      ...context,
      input: { id: draft.id, expectedVersion: draft.version, title: "Draft", summary: "", description: "", categoryId: null, examEnabled: true },
    });
    expect(draftOn.examEnabled).toBe(true);
  });

  it("soft-removing a lesson or section also soft-removes its questions", async () => {
    const context = authorContext(db);
    const course = await buildPublishableCourse(db, { poolSize: 2 });
    const quiz = await createLesson({ ...context, input: { type: "quiz", sectionId: course.sectionId, title: "Check", durationSeconds: 60 } });
    await createQuestion({ ...context, input: { pool: "lesson", lessonId: quiz.id, question: singleChoice(1) } });
    await db.run(sql.raw("create table learner_ref (lesson_id text not null references lessons(id) on delete restrict)"));
    await db.run(sql`insert into learner_ref (lesson_id) values (${quiz.id})`);

    await removeLesson({ ...context, input: { id: quiz.id, expectedVersion: 1 } });
    const lessonQuestions = await db.select().from(questions).where(eq(questions.lessonId, quiz.id)).all();
    expect(lessonQuestions.map((row) => row.removedAt)).toEqual([NOW]);

    await removeSection({ ...context, input: { id: course.sectionId, expectedVersion: 1 } });
    const examQuestions = await db.select().from(questions).where(eq(questions.sectionId, course.sectionId)).all();
    expect(examQuestions.map((row) => row.removedAt)).toEqual([NOW, NOW]);
  });
});

describe("renaming once public (decision 0054)", () => {
  const noFiles = createMemoryFileStore().store;

  it("a published course can be renamed, also after an unpublish; its hidden slug follows the title and its id stays", async () => {
    const context = authorContext(db);
    const course = await buildPublishableCourse(db);
    const published = await publishCourse({ ...context, input: { id: course.courseId, expectedVersion: course.version } });
    expect(published.slug).toBe("intro-to-sql");

    const renamed = await updateCourse({ ...context, input: { ...(await detailsOf(course.courseId)), title: "Brand new name!" } });
    expect(renamed).toMatchObject({ id: course.courseId, title: "Brand new name!", slug: "brand-new-name", status: "published" });
    // The public page still answers at the same id.
    expect(await getPublicCourse({ db, id: course.courseId })).toMatchObject({ title: "Brand new name!" });

    const unpublished = await unpublishCourse({ ...context, input: { id: course.courseId, expectedVersion: renamed.version } });
    const khmer = await updateCourse({ ...context, input: { ...(await detailsOf(course.courseId)), title: "មេរៀន" } });
    expect(khmer).toMatchObject({ title: "មេរៀន", slug: "course", version: unpublished.version + 1 });
  });

  it("a rename with a stale expectedVersion still gets 409 VERSION_CONFLICT and saves nothing", async () => {
    const context = authorContext(db);
    const course = await buildPublishableCourse(db);
    const published = await publishCourse({ ...context, input: { id: course.courseId, expectedVersion: course.version } });
    const stale = { ...(await detailsOf(course.courseId)), expectedVersion: published.version - 1, title: "Too late" };
    expect(await errorOf(updateCourse({ ...context, input: stale }))).toMatchObject({ code: "VERSION_CONFLICT", status: 409 });
    expect(await getCourseView({ db, id: course.courseId })).toMatchObject({ title: published.title, slug: published.slug });
  });

  it("a lesson of a published course can be renamed; a stale rename gets 409", async () => {
    const context = authorContext(db);
    const course = await buildPublishableCourse(db);
    await publishCourse({ ...context, input: { id: course.courseId, expectedVersion: course.version } });
    const before = await getLesson({ db, id: course.documentId });
    const input = { id: before.id, expectedVersion: before.version, title: "Reading, renamed", durationSeconds: before.durationSeconds };
    const renamed = await updateLesson({ ...context, files: noFiles, input });
    expect(renamed).toMatchObject({ id: before.id, title: "Reading, renamed", slug: "reading-renamed", version: before.version + 1 });
    expect(await errorOf(updateLesson({ ...context, files: noFiles, input: { ...input, title: "Stale" } }))).toMatchObject({ code: "VERSION_CONFLICT", status: 409 });
    expect((await getLesson({ db, id: before.id })).title).toBe("Reading, renamed");
  });
});
