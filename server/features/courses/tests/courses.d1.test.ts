import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { courses, courseUpdates, lessons } from "#server/db/schema/courses";
import { createLocalD1Db } from "#server/testing/d1";
import { insertTestAuthor } from "#server/testing/users";
import { createMemoryFileStore } from "#server/testing/files";
import type { Db } from "#server/utils/db";
import { newId } from "#server/utils/ids";
import { getPublicCourse, listCatalog } from "#server/features/courses/catalog.service";
import { createCategory, deleteCategory, listCategoriesForAdmin, reorderCategories } from "#server/features/courses/categories.service";
import { COURSE_PAGE_SIZE, createCourse, deleteCourse, getCourseView, listCoursePage, listCourses, publishCourse, unpublishCourse, updateCourse, uploadCourseCover } from "#server/features/courses/courses.service";
import { createLesson, getLesson, moveLesson, removeLesson, reorderLessons, updateLesson } from "#server/features/courses/lessons.service";
import { createQuestion, removeQuestion, reorderQuestions } from "#server/features/courses/questions.service";
import { createSection, removeSection, reorderSections } from "#server/features/courses/sections.service";
import { publishCourseUpdate, startCourseUpdate } from "#server/features/courses/course-updates.service";
import { authorContext, buildCourse, buildPublishableCourse, errorOf, fileOf, PNG_BYTES, singleChoice } from "./fixtures";

// The Worker's driver: drizzle's D1 batch is separate code from libsql's, and D1 words constraint errors its own
// way. The sort-order subqueries, the guards, the unique and foreign key mappings and the soft-remove fallback
// must all work here too.

let db: Db;
let dispose: () => Promise<void>;

beforeAll(async () => {
  ({ db, dispose } = await createLocalD1Db());
  await insertTestAuthor({ db });
}, 60_000);

afterAll(async () => {
  await dispose();
});

describe("course authoring on local D1", { timeout: 60_000 }, () => {
  it("builds, orders and moves an outline", async () => {
    const context = authorContext(db);
    const { courseId, sectionId, videoId, documentId } = await buildCourse({ db, title: "d1-outline" });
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

  it("pages an author's courses for the API, newest first, with their open updates (decision 0073)", async () => {
    await insertTestAuthor({ db, id: "paging-author" });
    const context = { ...authorContext(db), actorId: "paging-author" };
    const category = await createCategory({ ...context, input: { name: "Paging", slug: "paging" } });
    // Two full pages and 5 more. One statement holds few rows, because D1 binds at most 100 values.
    const made = Array.from({ length: 2 * COURSE_PAGE_SIZE + 5 }, (_, n) => ({
      id: newId(), ownerId: "paging-author", title: `Course ${n}`, slug: `course-${n}`, status: "published" as const, categoryId: category.id, publishedAt: 1, createdAt: n, updatedAt: n,
    }));
    for (let at = 0; at < made.length; at += 5) await db.insert(courses).values(made.slice(at, at + 5));
    const updated = [made[0]!, made[150]!, made.at(-1)!];
    for (const course of updated) await startCourseUpdate({ ...context, input: { courseId: course.id, expectedVersion: 1 } });
    await db.update(courseUpdates).set({ title: "In the update" }).where(eq(courseUpdates.courseId, made[150]!.id));

    const pages = [await listCoursePage({ db, actorId: "paging-author" })];
    while (pages.at(-1)!.nextAfter) pages.push(await listCoursePage({ db, actorId: "paging-author", after: pages.at(-1)!.nextAfter! }));
    expect(pages.map((page) => page.courses.length)).toEqual([COURSE_PAGE_SIZE, COURSE_PAGE_SIZE, 5]);
    const rows = pages.flatMap((page) => page.courses);
    expect(rows.map((row) => row.courseId)).toEqual(made.map((course) => course.id).reverse());
    expect(rows.filter((row) => row.updateId !== null).map((row) => row.courseId)).toEqual(updated.map((course) => course.id).reverse());
    expect(rows.find((row) => row.courseId === made[150]!.id)).toMatchObject({ title: "In the update", editedOnSite: true });
    expect(rows.find((row) => row.updateId === null)).toMatchObject({ version: 1, editedOnSite: null });
    // An exact last page has no next one.
    const exact = await listCoursePage({ db, actorId: "paging-author", after: made[COURSE_PAGE_SIZE]!.id });
    expect([exact.courses.length, exact.nextAfter]).toEqual([COURSE_PAGE_SIZE, null]);
  });

  it("reorders categories in one statement, refuses a stale version, and counts a course and its update once", async () => {
    const context = authorContext(db);
    await createCategory({ ...context, input: { name: "Order one", slug: "order-one" } });
    await createCategory({ ...context, input: { name: "Order two", slug: "order-two" } });
    const before = await listCategoriesForAdmin({ db });
    // "Paging" holds every course of the test above, three of them with an open update.
    expect(before.find((category) => category.slug === "paging")?.courseCount).toBe(2 * COURSE_PAGE_SIZE + 5);
    const order = before.toReversed().map(({ id, version }) => ({ id, expectedVersion: version }));
    const after = await reorderCategories({ ...context, input: { categories: order } });
    expect(after.map(({ id }) => id)).toEqual(order.map(({ id }) => id));
    expect(await errorOf(reorderCategories({ ...context, input: { categories: order } }))).toMatchObject({ code: "VERSION_CONFLICT" });
  });

  it("maps a duplicate category, a used category and stale versions; courses with the same title both save (decision 0054)", async () => {
    const context = authorContext(db);
    const category = await createCategory({ ...context, input: { name: "D1 data", slug: "d1-data" } });
    expect(await errorOf(createCategory({ ...context, input: { name: "d1 DATA", slug: "d1-other" } }))).toMatchObject({ code: "CATEGORY_NAME_TAKEN" });
    expect(await errorOf(createCategory({ ...context, input: { name: "Other", slug: "d1-data" } }))).toMatchObject({ code: "SLUG_TAKEN" });

    const course = await createCourse({ ...context, input: { title: "D1" } });
    const again = await createCourse({ ...context, input: { title: "D1" } });
    expect([course.slug, again.slug]).toEqual(["d1", "d1"]);
    const input = { id: course.id, expectedVersion: 1, title: "D1", summary: "", description: "", categoryId: category.id };
    await updateCourse({ ...context, input });
    expect(await errorOf(updateCourse({ ...context, input }))).toMatchObject({ code: "VERSION_CONFLICT" });
    expect(await errorOf(deleteCategory({ ...context, input: { id: category.id, expectedVersion: 1 } }))).toMatchObject({ code: "CATEGORY_IN_USE" });
  });

  it("deletes a draft with its outline, and a guarded upload", async () => {
    const context = authorContext(db);
    const { courseId } = await buildCourse({ db, title: "d1-delete" });
    const { store } = createMemoryFileStore();
    const { version } = await getCourseView({ db, actorId: "author-1", id: courseId });
    const withCover = await uploadCourseCover({ ...context, files: store, input: { id: courseId, expectedVersion: version, file: fileOf({
      bytes: PNG_BYTES,
      name: "a.png",
      type: "image/png",
    }) } });
    await deleteCourse({ ...context, input: { id: courseId, expectedVersion: withCover.version } });
    const left = await db.select().from(lessons).where(sql`${lessons.courseId} = ${courseId}`).all();
    expect(left).toHaveLength(0);
  });

  it("falls back to a soft remove when a restrict key blocks the delete", async () => {
    const context = authorContext(db);
    const { sectionId, videoId, documentId } = await buildCourse({ db, title: "d1-soft" });
    await db.run(sql.raw("create table learner_ref (lesson_id text not null references lessons(id) on delete restrict)"));
    await db.run(sql.raw(`insert into learner_ref (lesson_id) values ('${videoId}')`));

    const afterLesson = await removeLesson({ ...context, input: { id: videoId, expectedVersion: 1 } });
    expect(afterLesson.sections[0]?.lessons.map((lesson) => lesson.id)).toEqual([documentId]);
    const afterSection = await removeSection({ ...context, input: { id: sectionId, expectedVersion: 1 } });
    expect(afterSection.sections).toEqual([]);
    const rows = await db.select().from(lessons).where(sql`${lessons.sectionId} = ${sectionId}`).all();
    expect(rows.map((row) => row.removedAt !== null)).toEqual([true, true]);
  });

  it("publishes with the rules inside the SQL, guards the pool, and lets a published course and lesson be renamed (M5, decision 0054)", async () => {
    const context = authorContext(db);
    const course = await buildPublishableCourse({ db, key: "d1-publish", poolSize: 19 });
    const quiz = await createLesson({ ...context, input: { type: "quiz", sectionId: course.sectionId, title: "Quiz", durationSeconds: 60 } });
    const first = await createQuestion({ ...context, input: { pool: "lesson", lessonId: quiz.id, question: singleChoice({ n: 1, explanation: "Why" }) } });
    const second = await createQuestion({ ...context, input: { pool: "lesson", lessonId: quiz.id, question: singleChoice({ n: 2 }) } });
    const reordered = await reorderQuestions({ ...context, input: { lessonId: quiz.id, expectedVersion: 1, questionIds: [second.id, first.id] } });
    expect(reordered.questions.map((question) => question.id)).toEqual([second.id, first.id]);

    const versionNow = async () => (await getCourseView({ db, actorId: "author-1", id: course.courseId })).version;
    const tooSmall = await errorOf(publishCourse({ ...context, input: { id: course.courseId, expectedVersion: await versionNow() } }));
    expect(tooSmall).toMatchObject({ code: "COURSE_NOT_READY", data: { problems: ["EXAM_POOL_TOO_SMALL"] } });
    await createQuestion({ ...context, input: { pool: "exam", sectionId: course.sectionId, question: singleChoice({ n: 20 }) } });
    const published = await publishCourse({ ...context, input: { id: course.courseId, expectedVersion: await versionNow() } });
    expect(published).toMatchObject({ status: "published" });

    // Once published, edits go through a private update (M23): the pool rules are checked when it is published.
    const live = await getCourseView({ db, actorId: "author-1", id: course.courseId });
    expect(await errorOf(removeQuestion({ ...context, input: { id: course.questionIds[0]!, expectedVersion: 1 } }))).toMatchObject({ code: "UPDATE_NOT_STARTED" });
    const started = await startCourseUpdate({ ...context, input: { courseId: course.courseId, expectedVersion: live.liveVersion } });
    const details = { id: started.id, expectedVersion: started.version, title: started.title, summary: "", description: "", categoryId: started.categoryId };
    const raised = await updateCourse({ ...context, input: { ...details, examQuestionsPerTry: 11 } });
    expect(raised.publishProblems).toEqual(["EXAM_POOL_TOO_SMALL"]);
    expect(await errorOf(publishCourseUpdate({ ...context, input: { courseId: course.courseId, expectedVersion: raised.version } }))).toMatchObject({ code: "COURSE_NOT_READY" });
    // Renaming once public rewrites the hidden slug at publish; the address (the id) stays. A stale tab still gets 409.
    const renamed = await updateCourse({ ...context, input: { ...details, expectedVersion: raised.version, title: "D1 renamed", examQuestionsPerTry: 10 } });
    expect(renamed.title).toBe("D1 renamed");
    expect(await errorOf(updateCourse({ ...context, input: { ...details, title: "Stale" } }))).toMatchObject({ code: "VERSION_CONFLICT", status: 409 });
    // A lesson of the published course takes the title of its neighbour.
    const reading = await getLesson({ db, actorId: "author-1", id: course.documentId });
    const lessonInput = { id: reading.id, expectedVersion: reading.version, title: "Welcome", durationSeconds: 600 };
    expect(await updateLesson({ ...context, files: createMemoryFileStore().store, input: lessonInput })).toMatchObject({ title: "Welcome", slug: "welcome" });
    expect(await errorOf(updateLesson({ ...context, files: createMemoryFileStore().store, input: lessonInput }))).toMatchObject({ code: "VERSION_CONFLICT", status: 409 });
    const afterPublish = await publishCourseUpdate({ ...context, input: { courseId: course.courseId, expectedVersion: (await getCourseView({ db, actorId: "author-1", id: course.courseId })).version } });
    expect(afterPublish).toMatchObject({ title: "D1 renamed", slug: "d1-renamed", version: live.liveVersion + 1 });
    expect(await getPublicCourse({ db, id: course.courseId })).toMatchObject({ title: "D1 renamed" });
    // Raw SQL too: no trigger refuses a slug change any more (migration 0015).
    await db.run(sql`update courses set slug = 'd1-moved' where id = ${course.courseId}`);
    await db.run(sql`update lessons set slug = 'welcome' where id = ${course.videoId}`);

    const unpublished = await unpublishCourse({ ...context, input: { id: course.courseId, expectedVersion: afterPublish.version } });
    expect(unpublished.status).toBe("unpublished");
  });

  it("lists more than 100 courses of one author and marks the one with an open update", async () => {
    const context = authorContext(db);
    const course = await buildPublishableCourse({ db, key: "d1-many" });
    const published = await publishCourse({ ...context, input: { id: course.courseId, expectedVersion: course.version } });
    await startCourseUpdate({ ...context, input: { courseId: course.courseId, expectedVersion: published.version } });
    // D1 takes at most 100 bound parameters per statement; libsql has no such limit, so only this test sees it.
    for (let n = 1; n <= 101; n += 1) await createCourse({ ...context, input: { title: `Draft ${n}` } });

    const listed = await listCourses({ db, actorId: context.actorId });
    expect(listed.length).toBeGreaterThan(101);
    expect(listed.filter((item) => item.hasUpdate).map((item) => item.id)).toEqual([course.courseId]);
  });
});

describe("addresses use row ids on local D1 (migration 0015)", { timeout: 60_000 }, () => {
  it("has no slug lock trigger and no unique slug index", async () => {
    const rows = await db.all<{ type: string; name: string }>(
      sql`select type, name from sqlite_master where name in ('courses_slug_locked', 'lessons_slug_locked', 'courses_slug_unique', 'lessons_course_slug_unique')`,
    );
    expect(rows).toEqual([]);
  });

  it("saves two lessons with the same title in one course, on create and on rename", async () => {
    const context = authorContext(db);
    const { sectionId, videoId } = await buildCourse({ db, title: "d1-same-title" });
    const first = await createLesson({ ...context, input: { type: "document", sectionId, title: "Recap", durationSeconds: 60 } });
    const second = await createLesson({ ...context, input: { type: "document", sectionId, title: "Recap", durationSeconds: 60 } });
    expect([first.slug, second.slug]).toEqual(["recap", "recap"]);
    const renamed = await updateLesson({ ...context, files: createMemoryFileStore().store, input: { id: videoId, expectedVersion: 1, title: "Recap", durationSeconds: 300 } });
    expect(renamed).toMatchObject({ slug: "recap", version: 2 });
  });
});

describe("public catalog on local D1", { timeout: 60_000 }, () => {
  it("searches with 40 non-Latin characters and with % as plain text, and reads a course page", async () => {
    const context = authorContext(db);
    const course = await buildPublishableCourse({ db, key: "d1-catalog" });
    const view = await getCourseView({ db, actorId: "author-1", id: course.courseId });
    const saved = await updateCourse({
      ...context,
      input: { id: view.id, expectedVersion: view.version, title: "100% SQL", summary: "", description: "", categoryId: view.categoryId },
    });
    await publishCourse({ ...context, input: { id: course.courseId, expectedVersion: saved.version } });

    // 40 Khmer letters are 120 bytes: past D1's 50-byte LIKE pattern cap, fine for instr (decision 0022).
    expect((await listCatalog({ db, input: { q: "ក".repeat(40) } })).courses).toEqual([]);
    expect((await listCatalog({ db, input: { q: "0% s" } })).courses.map((item) => item.id)).toEqual([course.courseId]);
    expect((await listCatalog({ db, input: { q: "1%l" } })).courses).toEqual([]);
    const filtered = await listCatalog({ db, input: { category: "category-d1-catalog" } });
    expect(filtered.courses).toMatchObject([{ id: course.courseId, lessonCount: 2, estimatedSeconds: 900 }]);
    expect(await getPublicCourse({ db, id: course.courseId })).toMatchObject({ lessonCount: 2, firstLessonId: course.videoId });
  });
});
