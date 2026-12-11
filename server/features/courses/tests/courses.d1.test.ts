import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { lessons } from "#server/db/schema/courses";
import { createLocalD1Db } from "#server/testing/d1";
import { createMemoryFileStore } from "#server/testing/files";
import type { Db } from "#server/utils/db";
import { createCategory, deleteCategory } from "#server/features/courses/categories.service";
import { createCourse, deleteCourse, updateCourse, uploadCourseCover } from "#server/features/courses/courses.service";
import { createLesson, moveLesson, removeLesson, reorderLessons } from "#server/features/courses/lessons.service";
import { createSection, removeSection, reorderSections } from "#server/features/courses/sections.service";
import { authorContext, buildCourse, errorOf, fileOf, PNG_BYTES } from "./fixtures";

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
    const moved = await moveLesson({ ...context, input: { id: videoId, expectedVersion: 1, sectionId: second.id } });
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
});
