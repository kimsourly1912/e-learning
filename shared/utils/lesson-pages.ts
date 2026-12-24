import type { LessonType } from "#shared/courses";

// Course and lesson addresses (decisions 0054 and 0083). Every address uses the row's own id (UUID v7), never a slug, so
// a title change never changes an address:
// - /courses/<course id>                  the public course page
// - /courses/<course id>/<lesson id>      a lesson of a published course (until part B of 0083: documents only)
// - /learn/<course id>/<lesson id>        the player: a draft (its owner's preview) or an unpublished course (learners who
//                                         started it), and until part B every video and quiz
// - /learn/<course id>/exam               the course's final exam
// - /author/courses/<course id>/lessons/<lesson id>  the author's lesson editor
// The server (outline links, sitemap, canonical links, redirects) and the app build every address with these, and
// read one with its parser, so a link always points where the server serves it.

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A well-formed UUID in lower case (ids are stored lower case), or null. */
function idOf(part: string | undefined) {
  return part !== undefined && UUID_PATTERN.test(part) ? part.toLowerCase() : null;
}

function pathnameOf(path: string) {
  return path.split(/[?#]/, 1)[0] ?? "";
}

/** The public page of a course. Ids are UUIDs: no escaping needed. */
export function courseHref(courseId: string) {
  return `/courses/${courseId}`;
}

/** The page of a lesson of a published course. */
export function publicLessonPath(options: { courseId: string; lessonId: string }) {
  const { courseId, lessonId } = options;
  return `/courses/${courseId}/${lessonId}`;
}

/** The player page of a lesson. */
export function playerLessonPath(options: { courseId: string; lessonId: string }) {
  const { courseId, lessonId } = options;
  return `/learn/${courseId}/${lessonId}`;
}

/** The course's final exam page. Lesson ids are UUIDs, so never "exam". */
export function examPath(courseId: string) {
  return `/learn/${courseId}/exam`;
}

export interface LessonHrefOptions {
  courseId: string;
  /** The course's status is `published`. */
  coursePublished: boolean;
  lesson: { id: string; type: LessonType };
}

/**
 * Where this lesson lives now: `/courses/` while its course is published, else the player. Links and redirects
 * (findLessonRedirect) both ask here, so they always agree and can't loop. The type is asked about here only, until
 * part B's page shows videos and quizzes too (decision 0083).
 */
export function lessonHref(options: LessonHrefOptions) {
  const { courseId, coursePublished, lesson } = options;
  if (coursePublished && lesson.type === "document") return publicLessonPath({ courseId, lessonId: lesson.id });
  return playerLessonPath({ courseId, lessonId: lesson.id });
}

/** The course id in a course page path (`/courses/<course id>`), or null for any other path. */
export function parseCoursePath(path: string) {
  const parts = /^\/courses\/([^/]+)$/.exec(pathnameOf(path));
  const courseId = idOf(parts?.[1]);
  return courseId ? { courseId } : null;
}

/** The ids in a public lesson page path (`/courses/<course id>/<lesson id>`), or null for any other path. */
export function parsePublicLessonPath(path: string) {
  const parts = /^\/courses\/([^/]+)\/([^/]+)$/.exec(pathnameOf(path));
  const courseId = idOf(parts?.[1]);
  const lessonId = idOf(parts?.[2]);
  return courseId && lessonId ? { courseId, lessonId } : null;
}

/** The ids in a player path (`/learn/<course id>/<lesson id>`), or null for any other path (the exam included). */
export function parsePlayerLessonPath(path: string) {
  const parts = /^\/learn\/([^/]+)\/([^/]+)$/.exec(pathnameOf(path));
  const courseId = idOf(parts?.[1]);
  const lessonId = idOf(parts?.[2]);
  return courseId && lessonId ? { courseId, lessonId } : null;
}

/** The course id in an exam path (`/learn/<course id>/exam`), or null for any other path. */
export function parseExamPath(path: string) {
  const parts = /^\/learn\/([^/]+)\/exam$/.exec(pathnameOf(path));
  const courseId = idOf(parts?.[1]);
  return courseId ? { courseId } : null;
}

/** The ids in a lesson editor path (`/author/courses/<course id>/lessons/<lesson id>`), or null for any other path. */
export function parseLessonEditorPath(path: string) {
  const parts = /^\/author\/courses\/([^/]+)\/lessons\/([^/]+)$/.exec(pathnameOf(path));
  const courseId = idOf(parts?.[1]);
  const lessonId = idOf(parts?.[2]);
  return courseId && lessonId ? { courseId, lessonId } : null;
}

/** True if `path` is an author's lesson editor, with well-formed ids. Used for the CSP. */
export function isLessonEditorPage(path: string) {
  return parseLessonEditorPath(path) !== null;
}

/** True if `path` has the shape of a published course's lesson page (whatever the ids). Used for the CSP. */
export function isPublicLessonPage(path: string) {
  return /^\/courses\/[^/]+\/[^/]+$/.test(pathnameOf(path));
}
