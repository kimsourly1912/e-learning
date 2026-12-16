import { SLUG_PATTERN } from "#shared/courses";
import type { LessonType } from "#shared/courses";

// Lesson addresses (M16, docs/markdown-lessons.md "Public access"). A document lesson of a published course is a
// public, server-rendered page at /courses/<course slug>/<lesson slug>. Every other lesson opens in the player at
// /learn/<course slug>/<lesson id>: videos, quizzes, and documents of a course that isn't published (a learner who
// started it still reads them there). The server (outline links, sitemap, redirects) and the app use these rules, so
// a link always points where the server serves the lesson.

/** The public page of a document lesson. Both slugs are lower-case letters, digits and hyphens (no escaping needed). */
export function publicLessonPath(options: { courseSlug: string; lessonSlug: string }) {
  const { courseSlug, lessonSlug } = options;
  return `/courses/${courseSlug}/${lessonSlug}`;
}

/** The player page of a lesson (ids stay in player addresses, owner's decision Dec 16, M16). */
export function playerLessonPath(options: { courseSlug: string; lessonId: string }) {
  const { courseSlug, lessonId } = options;
  return `/learn/${courseSlug}/${lessonId}`;
}

export interface LessonHrefOptions {
  courseSlug: string;
  /** The course's status is `published`. */
  coursePublished: boolean;
  lesson: { id: string; slug: string; type: LessonType };
}

/** Where a link to this lesson goes: the public page for a document of a published course, else the player. */
export function lessonHref(options: LessonHrefOptions) {
  const { courseSlug, coursePublished, lesson } = options;
  if (coursePublished && lesson.type === "document") return publicLessonPath({ courseSlug, lessonSlug: lesson.slug });
  return playerLessonPath({ courseSlug, lessonId: lesson.id });
}

function pathnameOf(path: string) {
  return path.split(/[?#]/, 1)[0] ?? "";
}

/**
 * The slugs in a public lesson page path (`/courses/<course>/<lesson>`), or null for any other path. Only well-formed
 * slugs match, so the server never looks up anything else.
 */
export function parsePublicLessonPath(path: string) {
  const parts = /^\/courses\/([^/]+)\/([^/]+)$/.exec(pathnameOf(path));
  if (!parts || !SLUG_PATTERN.test(parts[1]!) || !SLUG_PATTERN.test(parts[2]!)) return null;
  return { courseSlug: parts[1]!, lessonSlug: parts[2]! };
}

/** True if `path` has the shape of a public lesson page (whatever the slugs). Used for ad pages and the CSP. */
export function isPublicLessonPage(path: string) {
  return /^\/courses\/[^/]+\/[^/]+$/.test(pathnameOf(path));
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The course slug and lesson id in a player path (`/learn/<course>/<lesson id>`), or null for any other path. */
export function parsePlayerLessonPath(path: string) {
  const parts = /^\/learn\/([^/]+)\/([^/]+)$/.exec(pathnameOf(path));
  if (!parts || !SLUG_PATTERN.test(parts[1]!) || !UUID_PATTERN.test(parts[2]!)) return null;
  return { courseSlug: parts[1]!, lessonId: parts[2]!.toLowerCase() };
}
