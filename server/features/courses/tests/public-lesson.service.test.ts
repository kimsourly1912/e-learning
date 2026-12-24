import { eq } from "drizzle-orm";
import * as v from "valibot";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { publicLessonPageViewSchema } from "#shared/contracts/lesson";
import { user } from "#server/db/schema/auth";
import { courses } from "#server/db/schema/courses";
import { createAuthorTestDb } from "#server/testing/db";
import { createMemoryFileStore } from "#server/testing/files";
import type { Db } from "#server/utils/db";
import { findLessonRedirect, getPublicLesson, listSitemapEntries } from "#server/features/courses/catalog.service";
import { getCourseView, publishCourse, unpublishCourse } from "#server/features/courses/courses.service";
import { documentSnippet } from "#server/features/courses/document.rules";
import { createLesson, getLesson, removeLesson, updateLesson } from "#server/features/courses/lessons.service";
import { createQuestion } from "#server/features/courses/questions.service";
import { createSection, removeSection } from "#server/features/courses/sections.service";
import { courseHref, examPath, playerLessonPath, publicLessonPath } from "#shared/utils/lesson-pages";
import { authorContext, buildPublishableCourse, changeLiveCourse, errorOf, insertEmptyLiveQuiz, NOW } from "./fixtures";

// The public lesson page (M16; every type since decision 0083): published courses only, the visitor view with no learner
// data and no quiz question, the outline's links, the description for the search snippet, and the address redirects.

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

/** The built course (video "Welcome", document "Reading") with a quiz "Check" of one question after them. */
async function buildCourseWithQuiz(options: { publish: boolean }) {
  const context = authorContext(db);
  const course = await buildPublishableCourse({ db, key: "quiz" });
  const quiz = await createLesson({ ...context, input: { type: "quiz", sectionId: course.sectionId, title: "Check", durationSeconds: 120 } });
  await createQuestion({ ...context, input: { pool: "lesson", lessonId: quiz.id, question: { type: "single", prompt: "SECRET prompt", explanation: "SECRET why", choices: [{ text: "SECRET right", correct: true }, { text: "SECRET wrong", correct: false }] } } });
  if (options.publish) {
    const { version } = await getCourseView({ db, actorId: "author-1", id: course.courseId });
    await publishCourse({ ...context, input: { id: course.courseId, expectedVersion: version } });
  }
  return { ...course, quizId: quiz.id };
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
      lesson: { id: course.readingId, type: "document", title: "Reading", durationSeconds: 600, video: null, hasPdf: false, description: "The SELECT statement reads rows from a table." },
      canonicalPath: at.reading,
      lessonCount: 3,
      previous: { title: "Welcome", type: "video", href: at.welcomePlayer },
      next: { title: "Extra", type: "document", href: at.extra },
    });
    expect(page.lesson.document?.nodes[0]).toEqual(["h2", { id: "section-select" }, "Select"]);
    expect(page.sections[0]?.lessons.map((lesson) => lesson.href)).toEqual([at.welcomePlayer, at.reading, at.extra]);
    // Nothing about a learner, a version, the Markdown or the hidden slug leaves the server.
    expect(JSON.stringify(page)).not.toMatch(/"(completed|version|documentBody|markdown|pdfKey|slug)"/);
  });

  it("serves a video with its reference, a quiz with only what the outline shows, and reads R2 for neither", async () => {
    const course = await buildCourseWithQuiz({ publish: true });
    const { courseId } = course;
    const read = vi.spyOn(files, "get");

    const video = await getPublicLesson({ db, files, courseId, lessonId: course.videoId });
    expect(v.is(publicLessonPageViewSchema, video)).toBe(true);
    // No description of its own: none is made up.
    expect(video.lesson).toEqual({
      id: course.videoId, type: "video", title: "Welcome", durationSeconds: 300, description: "", hasPdf: false, video: { source: "youtube", ref: "dQw4w9WgXcQ" }, document: null,
    });
    expect(video).toMatchObject({ canonicalPath: publicLessonPath({ courseId, lessonId: course.videoId }), previous: null, next: { title: "Reading" } });

    const quiz = await getPublicLesson({ db, files, courseId, lessonId: course.quizId });
    expect(v.is(publicLessonPageViewSchema, quiz)).toBe(true);
    // The whole lesson, key by key: no question, choice, answer or count of them.
    expect(quiz.lesson).toEqual({
      id: course.quizId, type: "quiz", title: "Check", durationSeconds: 120, description: "", hasPdf: false, video: null, document: null,
    });
    expect(Object.keys(quiz).sort()).toEqual(["canonicalPath", "course", "lesson", "lessonCount", "next", "previous", "sections"]);
    expect(JSON.stringify(quiz)).not.toMatch(/SECRET|question|choice|answer|correct/i);
    expect(read).not.toHaveBeenCalled();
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

  it("is 404 for a draft, an unpublished or taken-down course, a removed or hidden lesson, an unknown id and another course's lesson", async () => {
    const draft = await buildPublishableCourse({ db, key: "draft" });
    expect(await errorOf(getPublicLesson({ db, files, courseId: draft.courseId, lessonId: draft.documentId }))).toMatchObject({ code: "COURSE_NOT_FOUND", status: 404 });

    const course = await publishedCourse();
    const other = await publishedCourse("git");
    // Taken down, any type: the same answer as a draft or a missing course.
    await db.update(courses).set({ takenDownAt: NOW, takedownReason: "Copied", takenDownBy: "admin" }).where(eq(courses.id, other.courseId));
    for (const lessonId of [other.readingId, other.videoId]) {
      expect(await errorOf(getPublicLesson({ db, files, courseId: other.courseId, lessonId }))).toMatchObject({ code: "COURSE_NOT_FOUND", status: 404 });
    }
    await db.update(courses).set({ takenDownAt: null, takedownReason: null, takenDownBy: null }).where(eq(courses.id, other.courseId));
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

    // A quiz with no question is hidden (the owner's rule, M8).
    const emptyQuizId = await insertEmptyLiveQuiz({ db, courseId: course.courseId, sectionId: course.sectionId });
    expect(await errorOf(getPublicLesson({ db, files, courseId: course.courseId, lessonId: emptyQuizId }))).toMatchObject({ code: "LESSON_NOT_FOUND" });

    const { liveVersion } = await getCourseView({ db, actorId: "author-1", id: course.courseId });
    await unpublishCourse({ ...authorContext(db), input: { id: course.courseId, expectedVersion: liveVersion } });
    for (const lessonId of [course.readingId, course.videoId]) {
      expect(await errorOf(getPublicLesson({ db, files, courseId: course.courseId, lessonId }))).toMatchObject({ code: "COURSE_NOT_FOUND" });
    }
  });
});

type LessonKind = "reading" | "video" | "quiz";
type Address = "courses" | "learn";

const STATUSES = ["published", "unpublished", "draft", "taken down", "suspended author"] as const;
type CourseState = (typeof STATUSES)[number];

const inPlayer: Record<LessonKind, Address> = { reading: "learn", video: "learn", quiz: "learn" };
/** Where each lesson lives; null: no address redirects, the page answers its own 404 (or the owner's preview). */
const HOME: Record<CourseState, Record<LessonKind, Address> | null> = {
  // Part B of decision 0083: all three "courses".
  "published": { reading: "courses", video: "learn", quiz: "learn" },
  "unpublished": inPlayer,
  "suspended author": inPlayer,
  "draft": null,
  "taken down": null,
};

/** A course in this state with a reading, a video and a quiz. */
async function courseInState(state: CourseState) {
  const course = await buildCourseWithQuiz({ publish: state !== "draft" });
  if (state === "unpublished") {
    const { liveVersion } = await getCourseView({ db, actorId: "author-1", id: course.courseId });
    await unpublishCourse({ ...authorContext(db), input: { id: course.courseId, expectedVersion: liveVersion } });
  }
  if (state === "taken down") await db.update(courses).set({ takenDownAt: NOW, takedownReason: "Copied", takenDownBy: "admin" }).where(eq(courses.id, course.courseId));
  if (state === "suspended author") await db.update(user).set({ suspendedAt: new Date(NOW), suspendedReason: "Spam", suspendedBy: "admin" }).where(eq(user.id, "author-1"));
  return course;
}

describe("lesson address redirects (decision 0083)", () => {
  it.each(STATUSES)("a %s course: each lesson is sent to its one address, and never on from there", async (state) => {
    const course = await courseInState(state);
    const lessonIds: Record<LessonKind, string> = { reading: course.documentId, video: course.videoId, quiz: course.quizId };
    for (const kind of ["reading", "video", "quiz"] as const) {
      const ids = { courseId: course.courseId, lessonId: lessonIds[kind] };
      const at: Record<Address, string> = { courses: publicLessonPath(ids), learn: playerLessonPath(ids) };
      const home = HOME[state]?.[kind];
      for (const asked of ["courses", "learn"] as const) {
        const redirect = await findLessonRedirect({ db, path: `${at[asked]}?ref=mail&x=1` });
        const label = `${state} ${kind} at /${asked}`;
        if (home === undefined || home === asked) {
          expect(redirect, label).toBeNull();
          continue;
        }
        expect(redirect, label).toEqual({ status: 302, location: `${at[home]}?ref=mail&x=1`, cacheControl: "private, no-cache" });
        // Followed once, it stops there: no loop.
        expect(await findLessonRedirect({ db, path: redirect!.location }), `${label}, followed`).toBeNull();
      }
    }
  });

  it("read upper-case ids, and send them on in lower case", async () => {
    const course = await publishedCourse();
    const at = addressesOf(course);
    expect(await findLessonRedirect({ db, path: at.readingPlayer.toUpperCase().replace("/LEARN/", "/learn/") })).toMatchObject({ location: at.reading });
    expect(await findLessonRedirect({ db, path: at.reading.toUpperCase().replace("/COURSES/", "/courses/") })).toBeNull();
  });

  it("leave alone another course's lesson, a hidden or unknown lesson, other pages and malformed or slug addresses", async () => {
    const course = await publishedCourse();
    const other = await publishedCourse("git");
    const emptyQuizId = await insertEmptyLiveQuiz({ db, courseId: course.courseId, sectionId: course.sectionId });
    for (const path of [
      examPath(course.courseId),
      courseHref(course.courseId),
      playerLessonPath({ courseId: other.courseId, lessonId: course.readingId }),
      publicLessonPath({ courseId: other.courseId, lessonId: course.videoId }),
      publicLessonPath({ courseId: course.courseId, lessonId: emptyQuizId }),
      publicLessonPath({ courseId: course.courseId, lessonId: MISSING }),
      `/learn/course-sql/${course.readingId}`,
      `/courses/course-sql/welcome`,
      `/courses/${course.courseId}/welcome`,
    ]) {
      expect(await findLessonRedirect({ db, path }), path).toBeNull();
    }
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
