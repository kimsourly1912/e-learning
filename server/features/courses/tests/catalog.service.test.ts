import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { catalogListViewSchema } from "#shared/contracts/catalog";
import { publicCourseViewSchema, publicLessonViewSchema, publicSectionViewSchema } from "#shared/contracts/course";
import { playerLessonPath, publicLessonPath } from "#shared/utils/lesson-pages";
import { authorProfiles } from "#server/db/schema/authors";
import { courses, lessons, sections } from "#server/db/schema/courses";
import { createAuthorTestDb } from "#server/testing/db";
import { insertTestAuthor } from "#server/testing/users";
import { runBatch } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { getPublicCourse, listCatalog } from "#server/features/courses/catalog.service";
import { createCategory } from "#server/features/courses/categories.service";
import { getCourseView, publishCourse, unpublishCourse, updateCourse, uploadCourseCover } from "#server/features/courses/courses.service";
import { findStoredFile } from "#server/features/courses/files.service";
import { createLesson } from "#server/features/courses/lessons.service";
import { createQuestion } from "#server/features/courses/questions.service";
import { createSection } from "#server/features/courses/sections.service";
import { LIVE_CONTENT } from "#server/features/courses/content-target";
import { insertSectionStatement } from "#server/features/courses/sections.repository";
import { createMemoryFileStore } from "#server/testing/files";
import { authorContext, buildPublishableCourse, changeLiveCourse, errorOf, fileOf, insertEmptyLiveQuiz, NOW, PNG_BYTES, singleChoice } from "./fixtures";

// The public catalog and course page (plan M6): published courses only, the category filter and title search, the
// visible-lesson rule (empty quiz lessons and removed content left out), and no question data in any payload.

let db: Db;

beforeEach(async () => {
  ({ db } = await createAuthorTestDb());
});

interface PublishOptions {
  /** The course title unless `title` is given, and its category's label. */
  key: string;
  title?: string;
  categoryId?: string;
  /** Publish time, so tests can order courses. */
  at?: number;
}

/** A published course (category, a video lesson of 300 s and a document lesson of 600 s in one section). */
async function publishedCourse(options: PublishOptions) {
  const { key, title = key, categoryId, at = NOW } = options;
  const course = await buildPublishableCourse({ db, key });
  const context = { ...authorContext(db), now: at };
  const view = await getCourseView({ db, actorId: "author-1", id: course.courseId });
  const saved = await updateCourse({
    ...context,
    input: { id: view.id, expectedVersion: view.version, title, summary: "", description: "", categoryId: categoryId ?? view.categoryId },
  });
  const version = saved.version;
  const published = await publishCourse({ ...context, input: { id: course.courseId, expectedVersion: version } });
  return { ...course, version: published.version };
}

describe("the author's public name (M27)", () => {
  it("shows on the card and the course page, each course its own author's, and never the account's name", async () => {
    const course = await publishedCourse({ key: "named" });
    await db.insert(authorProfiles).values({ userId: "author-1", publicName: "Dara Teaches", updatedAt: NOW });
    await insertTestAuthor({ db, id: "author-2" });
    await db.insert(authorProfiles).values({ userId: "author-2", publicName: "Second Author", updatedAt: NOW });
    const other = await publishedCourse({ key: "other" });
    await db.update(courses).set({ ownerId: "author-2" }).where(eq(courses.id, other.courseId));

    const catalog = await listCatalog({ db, input: {} });
    expect(Object.fromEntries(catalog.courses.map((item) => [item.title, item.authorName]))).toEqual({ named: "Dara Teaches", other: "Second Author" });
    const page = await getPublicCourse({ db, id: course.courseId });
    expect(page.authorName).toBe("Dara Teaches");
    expect(JSON.stringify([catalog, page])).not.toContain("author-1");
  });
});

describe("catalog.list", () => {
  it("lists published courses only: never a draft or an unpublished course", async () => {
    await buildPublishableCourse({ db, key: "still-draft" });
    await publishedCourse({ key: "live-course" });
    const later = await publishedCourse({ key: "taken-down" });
    await unpublishCourse({ ...authorContext(db), input: { id: later.courseId, expectedVersion: later.version } });

    const catalog = await listCatalog({ db, input: {} });
    expect(catalog.courses.map((course) => course.title)).toEqual(["live-course"]);
    expect(catalog.categories.map((category) => category.slug)).toEqual(["category-live-course"]);
  });

  it("shows newest published first, with category, lesson count and estimated time", async () => {
    const older = await publishedCourse({ key: "older", at: NOW });
    await publishedCourse({ key: "newer", at: NOW + 1000 });

    const catalog = await listCatalog({ db, input: {} });
    expect(catalog.courses.map((course) => course.title)).toEqual(["newer", "older"]);
    expect(catalog.courses[1]).toEqual({
      id: older.courseId,
      title: "older",
      summary: "",
      coverUrl: null,
      category: { name: "Category older", slug: "category-older" },
      authorName: null,
      lessonCount: 2,
      estimatedSeconds: 900,
    });
  });

  it("filters by category slug; an unknown slug finds nothing", async () => {
    const context = authorContext(db);
    const design = await createCategory({ ...context, input: { name: "Design", slug: "design" } });
    await publishedCourse({ key: "sql-basics" });
    await publishedCourse({ key: "colour-theory", categoryId: design.id });

    const filtered = await listCatalog({ db, input: { category: "design" } });
    expect(filtered.courses.map((course) => course.title)).toEqual(["colour-theory"]);
    expect(filtered.categories.map((category) => category.slug).sort()).toEqual(["category-sql-basics", "design"]);

    expect((await listCatalog({ db, input: { category: "no-such-thing" } })).courses).toEqual([]);
  });

  it("searches titles by part of a word, ignoring case", async () => {
    await publishedCourse({ key: "sql", title: "Intro to SQL" });
    await publishedCourse({ key: "excel", title: "Excel for Beginners" });

    expect((await listCatalog({ db, input: { q: "sql" } })).courses.map((course) => course.title)).toEqual(["Intro to SQL"]);
    expect((await listCatalog({ db, input: { q: "BEGIN" } })).courses.map((course) => course.title)).toEqual(["Excel for Beginners"]);
    expect((await listCatalog({ db, input: { q: "python" } })).courses).toEqual([]);
    expect((await listCatalog({ db, input: { q: "" } })).courses).toHaveLength(2);
  });

  it("treats % and _ in a search as plain text, not wildcards (decision 0022)", async () => {
    await publishedCourse({ key: "sql", title: "Intro to SQL" });
    await publishedCourse({ key: "growth", title: "100% growth_hacks" });

    expect((await listCatalog({ db, input: { q: "%" } })).courses.map((course) => course.title)).toEqual(["100% growth_hacks"]);
    expect((await listCatalog({ db, input: { q: "_" } })).courses.map((course) => course.title)).toEqual(["100% growth_hacks"]);
    expect((await listCatalog({ db, input: { q: "in%sql" } })).courses).toEqual([]);
  });

  it("keeps a course with no visible lessons, with 0 lessons (shown as \"No lessons yet\")", async () => {
    // Publish refuses a course with no lessons (an update too, M23); a course published before may have lost them all.
    const course = await publishedCourse({ key: "emptied" });
    await db.update(lessons).set({ removedAt: NOW }).where(eq(lessons.courseId, course.courseId));

    const catalog = await listCatalog({ db, input: {} });
    expect(catalog.courses).toMatchObject([{ title: "emptied", lessonCount: 0, estimatedSeconds: 0 }]);
  });

  it("matches its output schema exactly", async () => {
    await publishedCourse({ key: "schema-check" });
    const catalog = await listCatalog({ db, input: {} });
    expect(Object.keys(catalog).sort()).toEqual(Object.keys(catalogListViewSchema.entries).sort());
  });
});

describe("course.getPublic", () => {
  it("is 404 COURSE_NOT_FOUND for a missing, draft or unpublished course", async () => {
    const draft = await buildPublishableCourse({ db, key: "still-draft" });
    const later = await publishedCourse({ key: "taken-down" });
    await unpublishCourse({ ...authorContext(db), input: { id: later.courseId, expectedVersion: later.version } });

    for (const id of ["01890000-0000-7000-8000-000000000000", draft.courseId, later.courseId]) {
      expect(await errorOf(getPublicCourse({ db, id }))).toMatchObject({ code: "COURSE_NOT_FOUND", status: 404 });
    }
  });

  it("shows the outline in order with each lesson's link; only quizzes need an account", async () => {
    const course = await publishedCourse({ key: "outline" });
    const context = authorContext(db);
    let quiz = { id: "" };
    await changeLiveCourse({
      db,
      courseId: course.courseId,
      change: async () => {
      const withSecond = await createSection({ ...context, input: { courseId: course.courseId, title: "Practice" } });
      const practice = withSecond.sections[1]!;
      quiz = await createLesson({ ...context, input: { type: "quiz", sectionId: practice.id, title: "Check", durationSeconds: 120 } });
      await createQuestion({ ...context, input: { pool: "lesson", lessonId: quiz.id, question: singleChoice() } });
    },
    });

    const page = await getPublicCourse({ db, id: course.courseId });
    expect(page).toMatchObject({ id: course.courseId, title: "outline", lessonCount: 3, estimatedSeconds: 1020, firstLessonId: course.videoId });
    expect(page.sections).toEqual([
      {
        title: "Basics",
        lessons: [
          { id: course.videoId, type: "video", title: "Welcome", durationSeconds: 300, needsAccount: false, href: playerLessonPath({ courseId: course.courseId, lessonId: course.videoId }) },
          { id: course.documentId, type: "document", title: "Reading", durationSeconds: 600, needsAccount: false, href: publicLessonPath({ courseId: course.courseId, lessonId: course.documentId }) },
        ],
      },
      { title: "Practice", lessons: [{ id: quiz.id, type: "quiz", title: "Check", durationSeconds: 120, needsAccount: true, href: playerLessonPath({ courseId: course.courseId, lessonId: quiz.id }) }] },
    ]);
  });

  it("leaves out a quiz lesson with no live questions, everywhere, and a section left empty", async () => {
    // Publish refuses an empty quiz (an update too, M23); a course published before may still have one.
    const course = await publishedCourse({ key: "empty-quiz" });
    const laterId = crypto.randomUUID();
    await runBatch({ db, steps: [{ statement: insertSectionStatement({ db, target: LIVE_CONTENT, id: laterId, courseId: course.courseId, title: "Later", now: NOW }) }] });
    await insertEmptyLiveQuiz({ db, courseId: course.courseId, sectionId: laterId, title: "Empty" });
    await insertEmptyLiveQuiz({ db, courseId: course.courseId, sectionId: course.sectionId, title: "Also empty" });

    const page = await getPublicCourse({ db, id: course.courseId });
    expect(page.sections.map((section) => section.title)).toEqual(["Basics"]);
    expect(page.sections[0]?.lessons.map((lesson) => lesson.title)).toEqual(["Welcome", "Reading"]);
    expect(page).toMatchObject({ lessonCount: 2, estimatedSeconds: 900 });
    expect((await listCatalog({ db, input: {} })).courses[0]).toMatchObject({ lessonCount: 2, estimatedSeconds: 900 });
  });

  it("leaves out removed lessons and lessons of removed sections (soft-removed once learners exist)", async () => {
    const course = await publishedCourse({ key: "removed" });
    await db.update(lessons).set({ removedAt: NOW }).where(eq(lessons.id, course.documentId));
    expect((await getPublicCourse({ db, id: course.courseId })).lessonCount).toBe(1);

    await db.update(sections).set({ removedAt: NOW }).where(eq(sections.id, course.sectionId));
    const page = await getPublicCourse({ db, id: course.courseId });
    expect(page).toMatchObject({ lessonCount: 0, firstLessonId: null, sections: [] });
    expect((await listCatalog({ db, input: {} })).courses[0]).toMatchObject({ lessonCount: 0 });
  });

  it("has no start lesson when every lesson is removed (\"No lessons yet\")", async () => {
    // Publish refuses a course with no lessons (an update too, M23); a course published before may have lost them all.
    const course = await publishedCourse({ key: "emptied" });
    await db.update(lessons).set({ removedAt: NOW }).where(eq(lessons.courseId, course.courseId));

    expect(await getPublicCourse({ db, id: course.courseId })).toMatchObject({ lessonCount: 0, firstLessonId: null, sections: [] });
  });
});

describe("public payloads carry no question or answer data", () => {
  it("the course page and catalog hold only their schema's fields, and no question text", async () => {
    const course = await publishedCourse({ key: "leak-check" });
    const context = authorContext(db);
    await changeLiveCourse({
      db,
      courseId: course.courseId,
      change: async () => {
      const quiz = await createLesson({ ...context, input: { type: "quiz", sectionId: course.sectionId, title: "Quiz", durationSeconds: 60 } });
      await createQuestion({
        ...context,
        input: { pool: "lesson", lessonId: quiz.id, question: { type: "single", prompt: "SECRET-PROMPT", explanation: "SECRET-WHY", choices: [{ text: "SECRET-RIGHT", correct: true }, { text: "SECRET-WRONG", correct: false }] } },
      });
    },
    });

    const page = await getPublicCourse({ db, id: course.courseId });
    expect(Object.keys(page).sort()).toEqual(Object.keys(publicCourseViewSchema.entries).sort());
    for (const section of page.sections) {
      expect(Object.keys(section).sort()).toEqual(Object.keys(publicSectionViewSchema.entries).sort());
      for (const lesson of section.lessons) {
        expect(Object.keys(lesson).sort()).toEqual(Object.keys(publicLessonViewSchema.entries).sort());
      }
    }
    const catalog = await listCatalog({ db, input: {} });
    // The exam switch is the one exam fact a visitor may see (M21: the page says how the certificate is earned).
    expect(typeof page.examEnabled).toBe("boolean");
    for (const payload of [JSON.stringify({ ...page, examEnabled: undefined }), JSON.stringify(catalog)]) {
      expect(payload).not.toMatch(/SECRET|answer|correct|explanation|prompt|choices|question|exam|version|status/i);
    }
  });
});

describe("covers", () => {
  it("a cover is public only while its course is published", async () => {
    const course = await buildPublishableCourse({ db, key: "cover-course" });
    const files = createMemoryFileStore();
    const context = authorContext(db);
    const withCover = await uploadCourseCover({ ...context, files: files.store, input: { id: course.courseId, expectedVersion: course.version, file: fileOf({
      bytes: PNG_BYTES,
      name: "c.png",
      type: "image/png",
    }) } });
    const [, ownerId, fileName] = withCover.coverUrl!.replace("/files/", "").split("/");
    const read = () => findStoredFile({ db, folder: "covers", ownerId: ownerId!, fileName: fileName! });

    expect(await read()).toMatchObject({ isPublic: false });
    const published = await publishCourse({ ...context, input: { id: course.courseId, expectedVersion: withCover.version } });
    expect(await read()).toMatchObject({ isPublic: true });
    expect((await getPublicCourse({ db, id: course.courseId })).coverUrl).toBe(withCover.coverUrl);
    await unpublishCourse({ ...context, input: { id: course.courseId, expectedVersion: published.version } });
    expect(await read()).toMatchObject({ isPublic: false });
  });

  it("an image no saved document shows is never public", async () => {
    const course = await publishedCourse({ key: "pdf-course" });
    const [row] = await db.select({ status: courses.status }).from(courses).where(eq(courses.id, course.courseId));
    expect(row?.status).toBe("published");
    expect(await findStoredFile({ db, folder: "lesson-images", ownerId: course.documentId, fileName: "0190a8f0-0000-7000-8000-000000000000.png" }))
      .toMatchObject({ isPublic: false });
  });
});
