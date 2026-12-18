import * as v from "valibot";
import { beforeEach, describe, expect, it } from "vitest";
import { publicLessonPageViewSchema } from "#shared/contracts/lesson";
import { createTestDb } from "#server/testing/db";
import { createMemoryFileStore } from "#server/testing/files";
import type { Db } from "#server/utils/db";
import { findLessonRedirect, getPublicLesson, listSitemapEntries } from "#server/features/courses/catalog.service";
import { getCourseView, publishCourse, unpublishCourse } from "#server/features/courses/courses.service";
import { documentSnippet } from "#server/features/courses/document.rules";
import { createLesson, getLesson, removeLesson, updateLesson } from "#server/features/courses/lessons.service";
import { createSection, removeSection } from "#server/features/courses/sections.service";
import { authorContext, buildPublishableCourse, errorOf } from "./fixtures";

// The public document lesson page (M16): published courses only, documents only, the visitor view with no learner
// data, the outline's links and the description for the search snippet.

let db: Db;
let files: ReturnType<typeof createMemoryFileStore>["store"];

beforeEach(async () => {
  ({ db } = await createTestDb());
  files = createMemoryFileStore().store;
});

const BODY = "## Select\n\nThe `SELECT` statement reads rows from a table.\n\n```sql\nSELECT 1;\n```\n";

/** A published course: video "Welcome", document "Reading" (BODY, no PDF) and document "Extra", in that order. */
async function publishedCourse(slug = "sql") {
  const context = authorContext(db);
  const course = await buildPublishableCourse(db, { slug });
  const reading = await getLesson({ db, id: course.documentId });
  await updateLesson({ ...context, files, input: { id: reading.id, expectedVersion: reading.version, title: "Reading", durationSeconds: 600, documentBody: BODY } });
  const extra = await createLesson({ ...context, input: { type: "document", sectionId: course.sectionId, title: "Extra", durationSeconds: 60 } });
  const published = await publishCourse({ ...context, input: { id: course.courseId, expectedVersion: course.version } });
  return { ...course, readingId: reading.id, extraId: extra.id, version: published.version };
}

describe("lesson.getPublic", () => {
  it("serves a document lesson of a published course with its tree, outline links and neighbours", async () => {
    const course = await publishedCourse();
    const page = await getPublicLesson({ db, files, courseSlug: "sql", lessonSlug: "reading" });
    expect(v.is(publicLessonPageViewSchema, page)).toBe(true);
    expect(page).toMatchObject({
      course: { slug: "sql", title: "Intro to SQL", coverUrl: null },
      lesson: { id: course.readingId, slug: "reading", title: "Reading", durationSeconds: 600, hasPdf: false, description: "The SELECT statement reads rows from a table." },
      canonicalPath: "/courses/sql/reading",
      lessonCount: 3,
      previous: { title: "Welcome", type: "video", href: `/learn/sql/${course.videoId}` },
      next: { title: "Extra", type: "document", href: "/courses/sql/extra" },
    });
    expect(page.lesson.document.nodes[0]).toEqual(["h2", { id: "section-select" }, "Select"]);
    expect(page.sections[0]?.lessons.map((lesson) => lesson.href)).toEqual([`/learn/sql/${course.videoId}`, "/courses/sql/reading", "/courses/sql/extra"]);
    // Nothing about a learner, a version or the Markdown leaves the server.
    expect(JSON.stringify(page)).not.toMatch(/"(completed|version|documentBody|markdown|pdfKey)"/);
  });

  it("uses the lesson's own description when it has one", async () => {
    const course = await publishedCourse();
    const lesson = await getLesson({ db, id: course.readingId });
    await updateLesson({ ...authorContext(db), files, input: { id: lesson.id, expectedVersion: lesson.version, title: "Reading", durationSeconds: 600, description: "Read rows with SELECT." } });
    expect((await getPublicLesson({ db, files, courseSlug: "sql", lessonSlug: "reading" })).lesson.description).toBe("Read rows with SELECT.");
  });

  it("is 404 for a draft, an unpublished course, a video or quiz lesson, a removed lesson and an unknown slug", async () => {
    await buildPublishableCourse(db, { slug: "draft" });
    expect(await errorOf(getPublicLesson({ db, files, courseSlug: "draft", lessonSlug: "reading" }))).toMatchObject({ code: "COURSE_NOT_FOUND", status: 404 });

    const course = await publishedCourse();
    expect(await errorOf(getPublicLesson({ db, files, courseSlug: "sql", lessonSlug: "welcome" }))).toMatchObject({ code: "LESSON_NOT_FOUND", status: 404 });
    expect(await errorOf(getPublicLesson({ db, files, courseSlug: "sql", lessonSlug: "nope" }))).toMatchObject({ code: "LESSON_NOT_FOUND" });

    const removed = await getLesson({ db, id: course.extraId });
    await removeLesson({ ...authorContext(db), input: { id: removed.id, expectedVersion: removed.version } });
    expect(await errorOf(getPublicLesson({ db, files, courseSlug: "sql", lessonSlug: removed.slug }))).toMatchObject({ code: "LESSON_NOT_FOUND" });

    await unpublishCourse({ ...authorContext(db), input: { id: course.courseId, expectedVersion: course.version } });
    expect(await errorOf(getPublicLesson({ db, files, courseSlug: "sql", lessonSlug: "reading" }))).toMatchObject({ code: "COURSE_NOT_FOUND" });
  });
});

describe("lesson address redirects", () => {
  it("301s an old player address of a public document, 302s a video's public address to the player, keeps the query", async () => {
    const course = await publishedCourse();
    expect(await findLessonRedirect({ db, path: `/learn/sql/${course.readingId}?ref=mail` })).toEqual({ status: 301, location: "/courses/sql/reading?ref=mail", cacheControl: "public, max-age=3600" });
    expect(await findLessonRedirect({ db, path: "/courses/sql/welcome" })).toEqual({ status: 302, location: `/learn/sql/${course.videoId}`, cacheControl: "private, no-cache" });
    // The page serves these as they are.
    for (const path of ["/courses/sql/reading", `/learn/sql/${course.videoId}`, "/courses/sql/nope", "/learn/sql/exam", "/courses/sql", `/learn/other/${course.readingId}`]) {
      expect(await findLessonRedirect({ db, path }), path).toBeNull();
    }
  });

  it("leaves a document of an unpublished course in the player, and never redirects a draft's lessons", async () => {
    const course = await publishedCourse();
    await unpublishCourse({ ...authorContext(db), input: { id: course.courseId, expectedVersion: course.version } });
    expect(await findLessonRedirect({ db, path: `/learn/sql/${course.readingId}` })).toBeNull();
    expect(await findLessonRedirect({ db, path: "/courses/sql/welcome" })).toBeNull();
    const draft = await buildPublishableCourse(db, { slug: "draft" });
    expect(await findLessonRedirect({ db, path: `/learn/draft/${draft.documentId}` })).toBeNull();
  });
});

describe("sitemap entries", () => {
  it("list home, the catalog, the lesson format page, published courses and their document lessons only", async () => {
    await publishedCourse();
    await buildPublishableCourse(db, { slug: "draft" });
    const paths = (await listSitemapEntries(db)).map((entry) => entry.path);
    expect(paths).toEqual(["/", "/courses", "/lesson-format", "/courses/sql", "/courses/sql/reading", "/courses/sql/extra"]);
  });

  it("leave out removed lessons, removed sections and unpublished courses", async () => {
    const context = authorContext(db);
    const course = await publishedCourse();
    // A second section with its own document, then the section is removed.
    const withSection = await createSection({ ...context, input: { courseId: course.courseId, title: "Later" } });
    const later = withSection.sections.at(-1)!;
    const inLater = await createLesson({ ...context, input: { type: "document", sectionId: later.id, title: "Later reading", durationSeconds: 60 } });
    expect((await listSitemapEntries(db)).map((entry) => entry.path)).toContain(`/courses/sql/${inLater.slug}`);
    const laterVersion = (await getCourseView({ db, id: course.courseId })).sections.find((section) => section.id === later.id)!.version;
    await removeSection({ ...context, input: { id: later.id, expectedVersion: laterVersion } });
    // A removed lesson.
    const extra = await getLesson({ db, id: course.extraId });
    await removeLesson({ ...context, input: { id: extra.id, expectedVersion: extra.version } });
    // A course that was published and then unpublished.
    const gone = await publishedCourse("git");
    await unpublishCourse({ ...context, input: { id: gone.courseId, expectedVersion: gone.version } });

    const paths = (await listSitemapEntries(db)).map((entry) => entry.path);
    expect(paths).toEqual(["/", "/courses", "/lesson-format", "/courses/sql", "/courses/sql/reading"]);
  });
});

describe("documentSnippet", () => {
  it("takes paragraph text, skips code and cuts at a word with an ellipsis", () => {
    const tree = { format: 1, nodes: [["h2", {}, "Title"], ["pre", {}, ["code", {}, "SELECT secret"]], ["p", {}, "One ", ["strong", {}, "two"]], ["note", {}, ["p", {}, "three"]]] as never };
    expect(documentSnippet(tree)).toBe("One two three");
    const long = { format: 1, nodes: [["p", {}, "word ".repeat(60)]] as never };
    const snippet = documentSnippet(long);
    expect(snippet.length).toBeLessThanOrEqual(155);
    expect(snippet).toMatch(/word…$/);
    expect(documentSnippet({ format: 1, nodes: [["h2", {}, "Only a heading"]] as never })).toBe("Only a heading");
  });
});
