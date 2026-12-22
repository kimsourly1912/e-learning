import * as v from "valibot";
import { beforeEach, describe, expect, it } from "vitest";
import { publicLessonPageViewSchema } from "#shared/contracts/lesson";
import { createAuthorTestDb } from "#server/testing/db";
import { createMemoryFileStore } from "#server/testing/files";
import type { Db } from "#server/utils/db";
import { findLessonRedirect, getPublicLesson, listSitemapEntries } from "#server/features/courses/catalog.service";
import { getCourseView, publishCourse, unpublishCourse } from "#server/features/courses/courses.service";
import { documentSnippet } from "#server/features/courses/document.rules";
import { createLesson, getLesson, removeLesson, updateLesson } from "#server/features/courses/lessons.service";
import { createSection, removeSection } from "#server/features/courses/sections.service";
import { courseHref, examPath, playerLessonPath, publicLessonPath } from "#shared/utils/lesson-pages";
import { authorContext, buildPublishableCourse, changeLiveCourse, errorOf } from "./fixtures";

// The public document lesson page (M16): published courses only, documents only, the visitor view with no learner
// data, the outline's links and the description for the search snippet.

let db: Db;
let files: ReturnType<typeof createMemoryFileStore>["store"];

beforeEach(async () => {
  ({ db } = await createAuthorTestDb());
  files = createMemoryFileStore().store;
});

const BODY = "## Select\n\nThe `SELECT` statement reads rows from a table.\n\n```sql\nSELECT 1;\n```\n";

/** A published course: video "Welcome", document "Reading" (BODY, no PDF) and document "Extra", in that order. */
async function publishedCourse(key = "sql") {
  const context = authorContext(db);
  const course = await buildPublishableCourse({ db, key });
  const reading = await getLesson({ db, actorId: "author-1", id: course.documentId });
  await updateLesson({ ...context, files, input: { id: reading.id, expectedVersion: reading.version, title: "Reading", durationSeconds: 600, documentBody: BODY } });
  const extra = await createLesson({ ...context, input: { type: "document", sectionId: course.sectionId, title: "Extra", durationSeconds: 60 } });
  const { version } = await getCourseView({ db, actorId: "author-1", id: course.courseId });
  const published = await publishCourse({ ...context, input: { id: course.courseId, expectedVersion: version } });
  return { ...course, readingId: reading.id, extraId: extra.id, version: published.version };
}

type Published = Awaited<ReturnType<typeof publishedCourse>>;

/** The public and player addresses of the course's lessons, from the builders. */
function addressesOf(course: Published) {
  const { courseId } = course;
  return {
    reading: publicLessonPath({ courseId, lessonId: course.readingId }),
    extra: publicLessonPath({ courseId, lessonId: course.extraId }),
    readingPlayer: playerLessonPath({ courseId, lessonId: course.readingId }),
    welcomePublic: publicLessonPath({ courseId, lessonId: course.videoId }),
    welcomePlayer: playerLessonPath({ courseId, lessonId: course.videoId }),
  };
}

const MISSING = "01890000-0000-7000-8000-000000000000";

describe("lesson.getPublic", () => {
  it("serves a document lesson of a published course with its tree, outline links and neighbours", async () => {
    const course = await publishedCourse();
    const at = addressesOf(course);
    const page = await getPublicLesson({ db, files, courseId: course.courseId, lessonId: course.readingId });
    expect(v.is(publicLessonPageViewSchema, page)).toBe(true);
    expect(page).toMatchObject({
      course: { id: course.courseId, title: "Intro to SQL", coverUrl: null },
      lesson: { id: course.readingId, title: "Reading", durationSeconds: 600, hasPdf: false, description: "The SELECT statement reads rows from a table." },
      canonicalPath: at.reading,
      lessonCount: 3,
      previous: { title: "Welcome", type: "video", href: at.welcomePlayer },
      next: { title: "Extra", type: "document", href: at.extra },
    });
    expect(page.lesson.document.nodes[0]).toEqual(["h2", { id: "section-select" }, "Select"]);
    expect(page.sections[0]?.lessons.map((lesson) => lesson.href)).toEqual([at.welcomePlayer, at.reading, at.extra]);
    // Nothing about a learner, a version, the Markdown or the hidden slug leaves the server.
    expect(JSON.stringify(page)).not.toMatch(/"(completed|version|documentBody|markdown|pdfKey|slug)"/);
  });

  it("uses the lesson's own description when it has one", async () => {
    const course = await publishedCourse();
    await changeLiveCourse({
      db,
      courseId: course.courseId,
      change: async () => {
      const lesson = await getLesson({ db, actorId: "author-1", id: course.readingId });
      await updateLesson({ ...authorContext(db), files, input: { id: lesson.id, expectedVersion: lesson.version, title: "Reading", durationSeconds: 600, description: "Read rows with SELECT." } });
    },
    });
    expect((await getPublicLesson({ db, files, courseId: course.courseId, lessonId: course.readingId })).lesson.description).toBe("Read rows with SELECT.");
  });

  it("keeps the address after a rename: the same id serves the new title", async () => {
    const course = await publishedCourse();
    await changeLiveCourse({
      db,
      courseId: course.courseId,
      change: async () => {
      const lesson = await getLesson({ db, actorId: "author-1", id: course.readingId });
      await updateLesson({ ...authorContext(db), files, input: { id: lesson.id, expectedVersion: lesson.version, title: "Reading, renamed", durationSeconds: 600 } });
    },
    });
    const page = await getPublicLesson({ db, files, courseId: course.courseId, lessonId: course.readingId });
    expect(page).toMatchObject({ lesson: { title: "Reading, renamed" }, canonicalPath: addressesOf(course).reading });
  });

  it("is 404 for a draft, an unpublished course, a video or quiz lesson, a removed lesson, an unknown id and another course's lesson", async () => {
    const draft = await buildPublishableCourse({ db, key: "draft" });
    expect(await errorOf(getPublicLesson({ db, files, courseId: draft.courseId, lessonId: draft.documentId }))).toMatchObject({ code: "COURSE_NOT_FOUND", status: 404 });

    const course = await publishedCourse();
    const other = await publishedCourse("git");
    expect(await errorOf(getPublicLesson({ db, files, courseId: course.courseId, lessonId: course.videoId }))).toMatchObject({ code: "LESSON_NOT_FOUND", status: 404 });
    expect(await errorOf(getPublicLesson({ db, files, courseId: course.courseId, lessonId: MISSING }))).toMatchObject({ code: "LESSON_NOT_FOUND" });
    expect(await errorOf(getPublicLesson({ db, files, courseId: MISSING, lessonId: course.readingId }))).toMatchObject({ code: "COURSE_NOT_FOUND" });
    // A real, public lesson id under the wrong course is not found: the pair must match.
    expect(await errorOf(getPublicLesson({ db, files, courseId: other.courseId, lessonId: course.readingId }))).toMatchObject({ code: "LESSON_NOT_FOUND", status: 404 });

    await changeLiveCourse({
      db,
      courseId: course.courseId,
      change: async () => {
      const removed = await getLesson({ db, actorId: "author-1", id: course.extraId });
      await removeLesson({ ...authorContext(db), input: { id: removed.id, expectedVersion: removed.version } });
    },
    });
    expect(await errorOf(getPublicLesson({ db, files, courseId: course.courseId, lessonId: course.extraId }))).toMatchObject({ code: "LESSON_NOT_FOUND" });

    const { liveVersion } = await getCourseView({ db, actorId: "author-1", id: course.courseId });
    await unpublishCourse({ ...authorContext(db), input: { id: course.courseId, expectedVersion: liveVersion } });
    expect(await errorOf(getPublicLesson({ db, files, courseId: course.courseId, lessonId: course.readingId }))).toMatchObject({ code: "COURSE_NOT_FOUND" });
  });
});

describe("lesson address redirects", () => {
  it("301s a player address of a public document, 302s a video's public address to the player, both keep the query", async () => {
    const course = await publishedCourse();
    const at = addressesOf(course);
    expect(await findLessonRedirect({ db, path: `${at.readingPlayer}?ref=mail&x=1` })).toEqual({ status: 301, location: `${at.reading}?ref=mail&x=1`, cacheControl: "public, max-age=3600" });
    expect(await findLessonRedirect({ db, path: `${at.welcomePublic}?t=30` })).toEqual({ status: 302, location: `${at.welcomePlayer}?t=30`, cacheControl: "private, no-cache" });
    // An upper-case address redirects to the lower-case one.
    expect(await findLessonRedirect({ db, path: at.readingPlayer.toUpperCase().replace("/LEARN/", "/learn/") })).toMatchObject({ status: 301, location: at.reading });
  });

  it("leaves alone what the page serves as it is, another course's lesson and malformed or slug addresses", async () => {
    const course = await publishedCourse();
    const other = await publishedCourse("git");
    const at = addressesOf(course);
    for (const path of [
      at.reading,
      at.welcomePlayer,
      examPath(course.courseId),
      courseHref(course.courseId),
      playerLessonPath({ courseId: other.courseId, lessonId: course.readingId }),
      publicLessonPath({ courseId: other.courseId, lessonId: course.videoId }),
      publicLessonPath({ courseId: course.courseId, lessonId: MISSING }),
      `/learn/course-sql/${course.readingId}`,
      `/courses/course-sql/welcome`,
      `/courses/${course.courseId}/welcome`,
    ]) {
      expect(await findLessonRedirect({ db, path }), path).toBeNull();
    }
  });

  it("leaves a document of an unpublished course in the player, and never redirects a draft's lessons", async () => {
    const course = await publishedCourse();
    const at = addressesOf(course);
    await unpublishCourse({ ...authorContext(db), input: { id: course.courseId, expectedVersion: course.version } });
    expect(await findLessonRedirect({ db, path: at.readingPlayer })).toBeNull();
    expect(await findLessonRedirect({ db, path: at.welcomePublic })).toBeNull();
    const draft = await buildPublishableCourse({ db, key: "draft" });
    expect(await findLessonRedirect({ db, path: playerLessonPath({ courseId: draft.courseId, lessonId: draft.documentId }) })).toBeNull();
  });
});

describe("sitemap entries", () => {
  it("list home, the catalog, the lesson format and docs pages, published courses and their document lessons only", async () => {
    const course = await publishedCourse();
    await buildPublishableCourse({ db, key: "draft" });
    const at = addressesOf(course);
    const paths = (await listSitemapEntries(db)).map((entry) => entry.path);
    expect(paths).toEqual(["/", "/courses", "/lesson-format", "/course-format", "/docs", "/docs/automation", "/docs/api", "/docs/ai-agents", courseHref(course.courseId), at.reading, at.extra]);
  });

  it("leave out removed lessons, removed sections and unpublished courses", async () => {
    const context = authorContext(db);
    const course = await publishedCourse();
    // A second section with its own document, then the section is removed (each published through an update, M23).
    let later = { id: "" };
    let inLater = { id: "" };
    await changeLiveCourse({
      db,
      courseId: course.courseId,
      change: async () => {
      const withSection = await createSection({ ...context, input: { courseId: course.courseId, title: "Later" } });
      later = withSection.sections.at(-1)!;
      inLater = await createLesson({ ...context, input: { type: "document", sectionId: later.id, title: "Later reading", durationSeconds: 60 } });
    },
    });
    expect((await listSitemapEntries(db)).map((entry) => entry.path)).toContain(publicLessonPath({ courseId: course.courseId, lessonId: inLater.id }));
    await changeLiveCourse({
      db,
      courseId: course.courseId,
      change: async () => {
      const laterVersion = (await getCourseView({ db, actorId: "author-1", id: course.courseId })).sections.find((section) => section.id === later.id)!.version;
      await removeSection({ ...context, input: { id: later.id, expectedVersion: laterVersion } });
      // A removed lesson.
      const extra = await getLesson({ db, actorId: "author-1", id: course.extraId });
      await removeLesson({ ...context, input: { id: extra.id, expectedVersion: extra.version } });
    },
    });
    // A course that was published and then unpublished.
    const gone = await publishedCourse("git");
    await unpublishCourse({ ...context, input: { id: gone.courseId, expectedVersion: gone.version } });

    const paths = (await listSitemapEntries(db)).map((entry) => entry.path);
    expect(paths).toEqual(["/", "/courses", "/lesson-format", "/course-format", "/docs", "/docs/automation", "/docs/api", "/docs/ai-agents", courseHref(course.courseId), addressesOf(course).reading]);
  });
});

describe("documentSnippet", () => {
  it("takes paragraph text, skips code and cuts at a word with an ellipsis", () => {
    const tree = { format: 1, nodes: [["h2", {}, "Title"], ["pre", {}, ["code", {}, "SELECT secret"]], ["p", {}, "One ", ["strong", {}, "two"]], ["note", {}, ["p", {}, "three"]]] as never };
    expect(documentSnippet({ tree })).toBe("One two three");
    const long = { format: 1, nodes: [["p", {}, "word ".repeat(60)]] as never };
    const snippet = documentSnippet({ tree: long });
    expect(snippet.length).toBeLessThanOrEqual(155);
    expect(snippet).toMatch(/word…$/);
    expect(documentSnippet({ tree: { format: 1, nodes: [["h2", {}, "Only a heading"]] as never } })).toBe("Only a heading");
  });
});
