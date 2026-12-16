import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { lessons } from "#server/db/schema/courses";
import { createLocalD1Db } from "#server/testing/d1";
import { createMemoryFileStore } from "#server/testing/files";
import type { Db } from "#server/utils/db";
import { isTriggerAbort } from "#server/utils/db-errors";
import { getPublicCourse, listCatalog } from "#server/features/courses/catalog.service";
import { createCategory, deleteCategory } from "#server/features/courses/categories.service";
import { createCourse, deleteCourse, getCourseView, publishCourse, unpublishCourse, updateCourse, uploadCourseCover } from "#server/features/courses/courses.service";
import { createLesson, moveLesson, removeLesson, reorderLessons } from "#server/features/courses/lessons.service";
import { createQuestion, removeQuestion, reorderQuestions } from "#server/features/courses/questions.service";
import { createSection, removeSection, reorderSections } from "#server/features/courses/sections.service";
import { authorContext, buildCourse, buildPublishableCourse, errorOf, fileOf, PNG_BYTES, singleChoice } from "./fixtures";

// The Worker's driver: drizzle's D1 batch is separate code from libsql's, and D1 words constraint errors its own
// way. The sort-order subqueries, the guards, the unique and foreign key mappings and the soft-remove fallback
// must all work here too.

let db: Db;
let dispose: () => Promise<void>;

beforeAll(async () => {
  ({ db, dispose } = await createLocalD1Db());
}, 60_000);

afterAll(async () => {
  await dispose();
});

describe("course authoring on local D1", () => {
  it("builds, orders and moves an outline", async () => {
    const context = authorContext(db);
    const { courseId, sectionId, videoId, documentId } = await buildCourse(db, "d1-outline");
    const withSecond = await createSection({ ...context, input: { courseId, title: "Second" } });
    const second = withSecond.sections[1]!;

    const sectionsOrdered = await reorderSections({ ...context, input: { courseId, expectedVersion: withSecond.version, sectionIds: [second.id, sectionId] } });
    expect(sectionsOrdered.sections.map((section) => section.title)).toEqual(["Second", "Basics"]);

    const lessonsOrdered = await reorderLessons({ ...context, input: { sectionId, expectedVersion: 1, lessonIds: [documentId, videoId] } });
    expect(lessonsOrdered.sections[1]?.lessons.map((lesson) => lesson.id)).toEqual([documentId, videoId]);

    await createLesson({ ...context, input: { type: "quiz", sectionId: second.id, title: "Quiz", durationSeconds: 60 } });
    const moved = await moveLesson({ ...context, files: createMemoryFileStore().store, input: { id: videoId, expectedVersion: 1, sectionId: second.id } });
    expect(moved.sections[0]?.lessons.map((lesson) => lesson.title)).toEqual(["Quiz", "Welcome"]);

    const stale = await errorOf(reorderSections({ ...context, input: { courseId, expectedVersion: withSecond.version, sectionIds: [sectionId, second.id] } }));
    expect(stale).toMatchObject({ code: "VERSION_CONFLICT" });
  });

  it("maps duplicate slugs, a used category and stale versions", async () => {
    const context = authorContext(db);
    const category = await createCategory({ ...context, input: { name: "D1 data", slug: "d1-data" } });
    expect(await errorOf(createCategory({ ...context, input: { name: "d1 DATA", slug: "d1-other" } }))).toMatchObject({ code: "CATEGORY_NAME_TAKEN" });
    expect(await errorOf(createCategory({ ...context, input: { name: "Other", slug: "d1-data" } }))).toMatchObject({ code: "SLUG_TAKEN" });

    const course = await createCourse({ ...context, input: { title: "D1", slug: "d1-course" } });
    expect(await errorOf(createCourse({ ...context, input: { title: "Again", slug: "d1-course" } }))).toMatchObject({ code: "SLUG_TAKEN" });
    const input = { id: course.id, expectedVersion: 1, title: "D1", slug: "d1-course", summary: "", description: "", categoryId: category.id };
    await updateCourse({ ...context, input });
    expect(await errorOf(updateCourse({ ...context, input }))).toMatchObject({ code: "VERSION_CONFLICT" });
    expect(await errorOf(deleteCategory({ ...context, input: { id: category.id, expectedVersion: 1 } }))).toMatchObject({ code: "CATEGORY_IN_USE" });
  });

  it("deletes a draft with its outline, and a guarded upload", async () => {
    const context = authorContext(db);
    const { courseId } = await buildCourse(db, "d1-delete");
    const { store } = createMemoryFileStore();
    const withCover = await uploadCourseCover({ ...context, files: store, input: { id: courseId, expectedVersion: 1, file: fileOf(PNG_BYTES, "a.png", "image/png") } });
    await deleteCourse({ ...context, input: { id: courseId, expectedVersion: withCover.version } });
    const left = await db.select().from(lessons).where(sql`${lessons.courseId} = ${courseId}`).all();
    expect(left).toHaveLength(0);
  });

  it("falls back to a soft remove when a restrict key blocks the delete", async () => {
    const context = authorContext(db);
    const { sectionId, videoId, documentId } = await buildCourse(db, "d1-soft");
    await db.run(sql.raw("create table learner_ref (lesson_id text not null references lessons(id) on delete restrict)"));
    await db.run(sql.raw(`insert into learner_ref (lesson_id) values ('${videoId}')`));

    const afterLesson = await removeLesson({ ...context, input: { id: videoId, expectedVersion: 1 } });
    expect(afterLesson.sections[0]?.lessons.map((lesson) => lesson.id)).toEqual([documentId]);
    const afterSection = await removeSection({ ...context, input: { id: sectionId, expectedVersion: 1 } });
    expect(afterSection.sections).toEqual([]);
    const rows = await db.select().from(lessons).where(sql`${lessons.sectionId} = ${sectionId}`).all();
    expect(rows.map((row) => row.removedAt !== null)).toEqual([true, true]);
  });

  it("publishes with the rules inside the SQL, guards the pool, and locks the slug (M5)", async () => {
    const context = authorContext(db);
    const course = await buildPublishableCourse(db, { slug: "d1-publish", poolSize: 19 });
    const quiz = await createLesson({ ...context, input: { type: "quiz", sectionId: course.sectionId, title: "Quiz", durationSeconds: 60 } });
    const first = await createQuestion({ ...context, input: { pool: "lesson", lessonId: quiz.id, question: singleChoice(1, "Why") } });
    const second = await createQuestion({ ...context, input: { pool: "lesson", lessonId: quiz.id, question: singleChoice(2) } });
    const reordered = await reorderQuestions({ ...context, input: { lessonId: quiz.id, expectedVersion: 1, questionIds: [second.id, first.id] } });
    expect(reordered.questions.map((question) => question.id)).toEqual([second.id, first.id]);

    const tooSmall = await errorOf(publishCourse({ ...context, input: { id: course.courseId, expectedVersion: course.version } }));
    expect(tooSmall).toMatchObject({ code: "COURSE_NOT_READY", data: { problems: ["EXAM_POOL_TOO_SMALL"] } });
    await createQuestion({ ...context, input: { pool: "exam", sectionId: course.sectionId, question: singleChoice(20) } });
    const published = await publishCourse({ ...context, input: { id: course.courseId, expectedVersion: course.version } });
    expect(published).toMatchObject({ status: "published", slugLocked: true });

    expect(await errorOf(removeQuestion({ ...context, input: { id: course.questionIds[0]!, expectedVersion: 1 } }))).toMatchObject({ code: "EXAM_POOL_TOO_SMALL" });
    expect(await errorOf(removeSection({ ...context, input: { id: course.sectionId, expectedVersion: 1 } }))).toMatchObject({ code: "EXAM_POOL_TOO_SMALL" });

    const view = await getCourseView({ db, id: course.courseId });
    const details = { id: view.id, expectedVersion: view.version, title: view.title, summary: "", description: "", categoryId: view.categoryId };
    expect(await errorOf(updateCourse({ ...context, input: { ...details, slug: "d1-moved" } }))).toMatchObject({ code: "SLUG_LOCKED" });
    expect(await errorOf(updateCourse({ ...context, input: { ...details, slug: view.slug, examQuestionsPerTry: 11 } }))).toMatchObject({ code: "EXAM_POOL_TOO_SMALL" });
    // The trigger is the last guard, also on D1.
    const raw = await errorOf(db.run(sql`update courses set slug = 'd1-moved' where id = ${course.courseId}`));
    expect(isTriggerAbort(raw, "COURSE_SLUG_LOCKED")).toBe(true);

    const unpublished = await unpublishCourse({ ...context, input: { id: course.courseId, expectedVersion: view.version } });
    expect(unpublished.status).toBe("unpublished");
  });
});

describe("public catalog on local D1", () => {
  it("searches with 40 non-Latin characters and with % as plain text, and reads a course page", async () => {
    const context = authorContext(db);
    const course = await buildPublishableCourse(db, { slug: "d1-catalog" });
    const view = await getCourseView({ db, id: course.courseId });
    const saved = await updateCourse({
      ...context,
      input: { id: view.id, expectedVersion: view.version, title: "100% SQL", slug: view.slug, summary: "", description: "", categoryId: view.categoryId },
    });
    await publishCourse({ ...context, input: { id: course.courseId, expectedVersion: saved.version } });

    // 40 Khmer letters are 120 bytes: past D1's 50-byte LIKE pattern cap, fine for instr (decision 0022).
    expect((await listCatalog({ db, input: { q: "ក".repeat(40) } })).courses).toEqual([]);
    expect((await listCatalog({ db, input: { q: "0% s" } })).courses.map((item) => item.slug)).toEqual(["d1-catalog"]);
    expect((await listCatalog({ db, input: { q: "1%l" } })).courses).toEqual([]);
    const filtered = await listCatalog({ db, input: { category: "category-d1-catalog" } });
    expect(filtered.courses).toMatchObject([{ slug: "d1-catalog", lessonCount: 2, estimatedSeconds: 900 }]);
    expect(await getPublicCourse({ db, slug: "d1-catalog" })).toMatchObject({ lessonCount: 2, firstLessonId: course.videoId });
  });
});
