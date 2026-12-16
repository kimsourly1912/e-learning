import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { catalogListViewSchema } from "#shared/contracts/catalog";
import { publicCourseViewSchema, publicLessonViewSchema, publicSectionViewSchema } from "#shared/contracts/course";
import { courses, lessons, sections } from "#server/db/schema/courses";
import { createTestDb } from "#server/testing/db";
import type { Db } from "#server/utils/db";
import { getPublicCourse, listCatalog } from "#server/features/courses/catalog.service";
import { createCategory } from "#server/features/courses/categories.service";
import { getCourseView, publishCourse, unpublishCourse, updateCourse, uploadCourseCover } from "#server/features/courses/courses.service";
import { findStoredFile } from "#server/features/courses/files.service";
import { createLesson, removeLesson } from "#server/features/courses/lessons.service";
import { createQuestion } from "#server/features/courses/questions.service";
import { createSection } from "#server/features/courses/sections.service";
import { createMemoryFileStore } from "#server/testing/files";
import { authorContext, buildPublishableCourse, errorOf, fileOf, NOW, PNG_BYTES, singleChoice } from "./fixtures";

// The public catalog and course page (plan M6): published courses only, the category filter and title search, the
// visible-lesson rule (empty quiz lessons and removed content left out), and no question data in any payload.

let db: Db;

beforeEach(async () => {
  ({ db } = await createTestDb());
});

interface PublishOptions {
  slug: string;
  title?: string;
  categoryId?: string;
  /** Publish time, so tests can order courses. */
  at?: number;
}

/** A published course (category, a video lesson of 300 s and a document lesson of 600 s in one section). */
async function publishedCourse(options: PublishOptions) {
  const { slug, title, categoryId, at = NOW } = options;
  const course = await buildPublishableCourse(db, { slug });
  const context = { ...authorContext(db), now: at };
  let version = course.version;
  if (title || categoryId) {
    const view = await getCourseView({ db, id: course.courseId });
    const saved = await updateCourse({
      ...context,
      input: { id: view.id, expectedVersion: view.version, title: title ?? view.title, slug, summary: `About ${slug}`, description: "", categoryId: categoryId ?? view.categoryId },
    });
    version = saved.version;
  }
  const published = await publishCourse({ ...context, input: { id: course.courseId, expectedVersion: version } });
  return { ...course, version: published.version };
}

describe("catalog.list", () => {
  it("lists published courses only: never a draft or an unpublished course", async () => {
    await buildPublishableCourse(db, { slug: "still-draft" });
    await publishedCourse({ slug: "live-course" });
    const later = await publishedCourse({ slug: "taken-down" });
    await unpublishCourse({ ...authorContext(db), input: { id: later.courseId, expectedVersion: later.version } });

    const catalog = await listCatalog({ db, input: {} });
    expect(catalog.courses.map((course) => course.slug)).toEqual(["live-course"]);
    expect(catalog.categories.map((category) => category.slug)).toEqual(["category-live-course"]);
  });

  it("shows newest published first, with category, lesson count and estimated time", async () => {
    await publishedCourse({ slug: "older", at: NOW });
    await publishedCourse({ slug: "newer", at: NOW + 1000 });

    const catalog = await listCatalog({ db, input: {} });
    expect(catalog.courses.map((course) => course.slug)).toEqual(["newer", "older"]);
    expect(catalog.courses[1]).toEqual({
      slug: "older",
      title: "Intro to SQL",
      summary: "",
      coverUrl: null,
      category: { name: "Category older", slug: "category-older" },
      lessonCount: 2,
      estimatedSeconds: 900,
    });
  });

  it("filters by category slug; an unknown slug finds nothing", async () => {
    const context = authorContext(db);
    const design = await createCategory({ ...context, input: { name: "Design", slug: "design" } });
    await publishedCourse({ slug: "sql-basics" });
    await publishedCourse({ slug: "colour-theory", categoryId: design.id });

    const filtered = await listCatalog({ db, input: { category: "design" } });
    expect(filtered.courses.map((course) => course.slug)).toEqual(["colour-theory"]);
    expect(filtered.categories.map((category) => category.slug).sort()).toEqual(["category-sql-basics", "design"]);

    expect((await listCatalog({ db, input: { category: "no-such-thing" } })).courses).toEqual([]);
  });

  it("searches titles by part of a word, ignoring case", async () => {
    await publishedCourse({ slug: "sql", title: "Intro to SQL" });
    await publishedCourse({ slug: "excel", title: "Excel for Beginners" });

    expect((await listCatalog({ db, input: { q: "sql" } })).courses.map((course) => course.slug)).toEqual(["sql"]);
    expect((await listCatalog({ db, input: { q: "BEGIN" } })).courses.map((course) => course.slug)).toEqual(["excel"]);
    expect((await listCatalog({ db, input: { q: "python" } })).courses).toEqual([]);
    expect((await listCatalog({ db, input: { q: "" } })).courses).toHaveLength(2);
  });

  it("treats % and _ in a search as plain text, not wildcards (decision 0022)", async () => {
    await publishedCourse({ slug: "sql", title: "Intro to SQL" });
    await publishedCourse({ slug: "growth", title: "100% growth_hacks" });

    expect((await listCatalog({ db, input: { q: "%" } })).courses.map((course) => course.slug)).toEqual(["growth"]);
    expect((await listCatalog({ db, input: { q: "_" } })).courses.map((course) => course.slug)).toEqual(["growth"]);
    expect((await listCatalog({ db, input: { q: "in%sql" } })).courses).toEqual([]);
  });

  it("keeps a course with no visible lessons, with 0 lessons (shown as \"No lessons yet\")", async () => {
    const course = await publishedCourse({ slug: "emptied" });
    const context = authorContext(db);
    await removeLesson({ ...context, input: { id: course.videoId, expectedVersion: 1 } });
    await removeLesson({ ...context, input: { id: course.documentId, expectedVersion: 1 } });

    const catalog = await listCatalog({ db, input: {} });
    expect(catalog.courses).toMatchObject([{ slug: "emptied", lessonCount: 0, estimatedSeconds: 0 }]);
  });

  it("matches its output schema exactly", async () => {
    await publishedCourse({ slug: "schema-check" });
    const catalog = await listCatalog({ db, input: {} });
    expect(Object.keys(catalog).sort()).toEqual(Object.keys(catalogListViewSchema.entries).sort());
  });
});

describe("course.getPublic", () => {
  it("is 404 COURSE_NOT_FOUND for a missing, draft or unpublished course", async () => {
    await buildPublishableCourse(db, { slug: "still-draft" });
    const later = await publishedCourse({ slug: "taken-down" });
    await unpublishCourse({ ...authorContext(db), input: { id: later.courseId, expectedVersion: later.version } });

    for (const slug of ["no-such-course", "still-draft", "taken-down"]) {
      expect(await errorOf(getPublicCourse({ db, slug }))).toMatchObject({ code: "COURSE_NOT_FOUND", status: 404 });
    }
  });

  it("shows the outline in order with each lesson's link; only quizzes need an account", async () => {
    const course = await publishedCourse({ slug: "outline" });
    const context = authorContext(db);
    const withSecond = await createSection({ ...context, input: { courseId: course.courseId, title: "Practice" } });
    const practice = withSecond.sections[1]!;
    const quiz = await createLesson({ ...context, input: { type: "quiz", sectionId: practice.id, title: "Check", durationSeconds: 120 } });
    await createQuestion({ ...context, input: { pool: "lesson", lessonId: quiz.id, question: singleChoice() } });

    const page = await getPublicCourse({ db, slug: "outline" });
    expect(page).toMatchObject({ slug: "outline", lessonCount: 3, estimatedSeconds: 1020, firstLessonId: course.videoId });
    expect(page.sections).toEqual([
      {
        title: "Basics",
        lessons: [
          { id: course.videoId, slug: "welcome", type: "video", title: "Welcome", durationSeconds: 300, needsAccount: false, href: `/learn/outline/${course.videoId}` },
          { id: course.documentId, slug: "reading", type: "document", title: "Reading", durationSeconds: 600, needsAccount: false, href: "/courses/outline/reading" },
        ],
      },
      { title: "Practice", lessons: [{ id: quiz.id, slug: "check", type: "quiz", title: "Check", durationSeconds: 120, needsAccount: true, href: `/learn/outline/${quiz.id}` }] },
    ]);
  });

  it("leaves out a quiz lesson with no live questions, everywhere, and a section left empty", async () => {
    const course = await publishedCourse({ slug: "empty-quiz" });
    const context = authorContext(db);
    const withSecond = await createSection({ ...context, input: { courseId: course.courseId, title: "Later" } });
    await createLesson({ ...context, input: { type: "quiz", sectionId: withSecond.sections[1]!.id, title: "Empty", durationSeconds: 120 } });
    await createLesson({ ...context, input: { type: "quiz", sectionId: course.sectionId, title: "Also empty", durationSeconds: 60 } });

    const page = await getPublicCourse({ db, slug: "empty-quiz" });
    expect(page.sections.map((section) => section.title)).toEqual(["Basics"]);
    expect(page.sections[0]?.lessons.map((lesson) => lesson.title)).toEqual(["Welcome", "Reading"]);
    expect(page).toMatchObject({ lessonCount: 2, estimatedSeconds: 900 });
    expect((await listCatalog({ db, input: {} })).courses[0]).toMatchObject({ lessonCount: 2, estimatedSeconds: 900 });
  });

  it("leaves out removed lessons and lessons of removed sections (soft-removed once learners exist)", async () => {
    const course = await publishedCourse({ slug: "removed" });
    await db.update(lessons).set({ removedAt: NOW }).where(eq(lessons.id, course.documentId));
    expect((await getPublicCourse({ db, slug: "removed" })).lessonCount).toBe(1);

    await db.update(sections).set({ removedAt: NOW }).where(eq(sections.id, course.sectionId));
    const page = await getPublicCourse({ db, slug: "removed" });
    expect(page).toMatchObject({ lessonCount: 0, firstLessonId: null, sections: [] });
    expect((await listCatalog({ db, input: {} })).courses[0]).toMatchObject({ lessonCount: 0 });
  });

  it("has no start lesson when every lesson is removed (\"No lessons yet\")", async () => {
    const course = await publishedCourse({ slug: "emptied" });
    const context = authorContext(db);
    await removeLesson({ ...context, input: { id: course.videoId, expectedVersion: 1 } });
    await removeLesson({ ...context, input: { id: course.documentId, expectedVersion: 1 } });

    expect(await getPublicCourse({ db, slug: "emptied" })).toMatchObject({ lessonCount: 0, firstLessonId: null, sections: [] });
  });
});

describe("public payloads carry no question or answer data", () => {
  it("the course page and catalog hold only their schema's fields, and no question text", async () => {
    const course = await publishedCourse({ slug: "leak-check" });
    const context = authorContext(db);
    const quiz = await createLesson({ ...context, input: { type: "quiz", sectionId: course.sectionId, title: "Quiz", durationSeconds: 60 } });
    await createQuestion({
      ...context,
      input: { pool: "lesson", lessonId: quiz.id, question: { type: "single", prompt: "SECRET-PROMPT", explanation: "SECRET-WHY", choices: [{ text: "SECRET-RIGHT", correct: true }, { text: "SECRET-WRONG", correct: false }] } },
    });

    const page = await getPublicCourse({ db, slug: "leak-check" });
    expect(Object.keys(page).sort()).toEqual(Object.keys(publicCourseViewSchema.entries).sort());
    for (const section of page.sections) {
      expect(Object.keys(section).sort()).toEqual(Object.keys(publicSectionViewSchema.entries).sort());
      for (const lesson of section.lessons) {
        expect(Object.keys(lesson).sort()).toEqual(Object.keys(publicLessonViewSchema.entries).sort());
      }
    }
    const catalog = await listCatalog({ db, input: {} });
    for (const payload of [JSON.stringify(page), JSON.stringify(catalog)]) {
      expect(payload).not.toMatch(/SECRET|answer|correct|explanation|prompt|choices|question|exam|version|status/i);
    }
  });
});

describe("covers", () => {
  it("a cover is public only while its course is published", async () => {
    const course = await buildPublishableCourse(db, { slug: "cover-course" });
    const files = createMemoryFileStore();
    const context = authorContext(db);
    const withCover = await uploadCourseCover({ ...context, files: files.store, input: { id: course.courseId, expectedVersion: course.version, file: fileOf(PNG_BYTES, "c.png", "image/png") } });
    const [, ownerId, fileName] = withCover.coverUrl!.replace("/files/", "").split("/");
    const read = () => findStoredFile({ db, folder: "covers", ownerId: ownerId!, fileName: fileName! });

    expect(await read()).toMatchObject({ isPublic: false });
    const published = await publishCourse({ ...context, input: { id: course.courseId, expectedVersion: withCover.version } });
    expect(await read()).toMatchObject({ isPublic: true });
    expect((await getPublicCourse({ db, slug: "cover-course" })).coverUrl).toBe(withCover.coverUrl);
    await unpublishCourse({ ...context, input: { id: course.courseId, expectedVersion: published.version } });
    expect(await read()).toMatchObject({ isPublic: false });
  });

  it("an image no saved document shows is never public", async () => {
    const course = await publishedCourse({ slug: "pdf-course" });
    const [row] = await db.select({ status: courses.status }).from(courses).where(eq(courses.id, course.courseId));
    expect(row?.status).toBe("published");
    expect(await findStoredFile({ db, folder: "lesson-images", ownerId: course.documentId, fileName: "0190a8f0-0000-7000-8000-000000000000.png" }))
      .toMatchObject({ isPublic: false });
  });
});
