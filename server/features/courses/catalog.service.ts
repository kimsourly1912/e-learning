import type { CatalogListInput } from "#shared/contracts/catalog";
import { DOCS_PAGES } from "#shared/docs-pages/pages";
import type { Db } from "#server/utils/db";
import type { FileStore } from "#server/utils/file-store";
import { getPublicNames } from "#server/features/authors";
import { toCatalogCategoryView, toCatalogCourseView, toPublicCourseView, toPublicLessonPageView } from "./catalog.mappers";
import { courseHref, lessonHref, parsePlayerLessonPath, parsePublicLessonPath, playerLessonPath, publicLessonPath } from "#shared/utils/lesson-pages";
import {
  findPublishedCourse,
  listPublicDocumentLessons,
  listPublishedCourseIds,
  listCategoriesWithPublishedCourses,
  listPublishedCourseRows,
  listVisibleLessonTotals,
  listVisibleLessonsOfCourse,
} from "./catalog.repository";
import { buildOutline } from "./catalog.rules";
import { courseNotFoundError, lessonNotFoundError } from "./courses.errors";
import { loadDocumentTree } from "./document.service";
import { findVisibleLessonContent, listVisiblePlayerLessonsByIds } from "./player.repository";

// Public catalog, course pages (plan M6) and lesson pages (M16). Anyone may call these; they serve published courses
// only (findLessonRedirect also knows an unpublished one, to send its lessons to the player).

export interface ListCatalogOptions {
  db: Db;
  input: CatalogListInput;
}

/**
 * Published courses for the catalog, filtered by category slug and title search, plus the categories for the
 * filter. A course with no visible lesson still shows, with 0 lessons ("No lessons yet", decided 2026-12-11).
 */
export async function listCatalog(options: ListCatalogOptions) {
  const { db, input } = options;
  const search = input.q ? input.q : undefined;
  const [categoryRows, courseRows, totals] = await Promise.all([
    listCategoriesWithPublishedCourses(db),
    listPublishedCourseRows({ db, categorySlug: input.category, search }),
    listVisibleLessonTotals(db),
  ]);
  const names = await getPublicNames({ db, userIds: courseRows.map((course) => course.ownerId) });
  const totalsByCourse = new Map(totals.map((row) => [row.courseId, row]));
  return {
    categories: categoryRows.map(toCatalogCategoryView),
    courses: courseRows.map((course) => {
      const total = totalsByCourse.get(course.id);
      return toCatalogCourseView({
        course,
        authorName: names.get(course.ownerId) ?? null,
        lessonCount: total?.lessonCount ?? 0,
        estimatedSeconds: total?.estimatedSeconds ?? 0,
      });
    }),
  };
}

/**
 * A published course's public page by id. 404 COURSE_NOT_FOUND for a missing, draft or unpublished one, the same
 * for each, so a visitor can't tell a draft from a missing course. (M8 opens unpublished courses to learners who
 * started them, on the lesson pages.)
 */
export async function getPublicCourse(options: { db: Db; id: string }) {
  const { db, id } = options;
  const course = await findPublishedCourse({ db, id });
  if (!course) throw courseNotFoundError();
  const [lessons, names] = await Promise.all([
    listVisibleLessonsOfCourse({ db, courseId: course.id }),
    getPublicNames({ db, userIds: [course.ownerId] }),
  ]);
  return toPublicCourseView({ course, authorName: names.get(course.ownerId) ?? null, outline: buildOutline(lessons) });
}

export interface GetPublicLessonOptions {
  db: Db;
  /** R2: a document's render tree (read for a document only). */
  files: FileStore;
  courseId: string;
  lessonId: string;
  requestId?: string;
}

/**
 * A lesson's public page (M16; every type since decision 0083): the visitor view, the same for everyone (decision 0023).
 * A document comes with its tree and a video with its reference; a quiz with only what the outline shows, and its
 * questions stay behind quiz.get. 404 COURSE_NOT_FOUND for a missing, draft, unpublished or taken-down course (as on the
 * course page); 404 LESSON_NOT_FOUND for an id that isn't a visible lesson of that course.
 */
export async function getPublicLesson(options: GetPublicLessonOptions) {
  const { db, files, courseId, lessonId, requestId } = options;
  const course = await findPublishedCourse({ db, id: courseId });
  if (!course) throw courseNotFoundError();
  const outline = buildOutline(await listVisibleLessonsOfCourse({ db, courseId: course.id }));
  // Only this course's outline is searched, so a lesson of another course is not found.
  const listed = outline.sections.flatMap((section) => section.lessons).find((lesson) => lesson.id === lessonId);
  if (!listed) throw lessonNotFoundError();
  // Read with the same visibility SQL; undefined only if the lesson was removed between the two reads.
  const row = await findVisibleLessonContent({ db, courseId: course.id, lessonId: listed.id });
  if (!row) throw lessonNotFoundError();
  const document = row.type === "document" && row.documentBody !== null
    ? await loadDocumentTree({ files, lessonId: row.id, version: row.version, markdown: row.documentBody, requestId })
    : null;
  return toPublicLessonPageView({
    course,
    outline,
    lesson: {
      ...listed,
      description: row.description,
      hasPdf: row.type === "document" && row.pdfKey !== null,
      video: row.type === "video" && row.videoSource && row.videoRef ? { source: row.videoSource, ref: row.videoRef } : null,
    },
    document,
  });
}

export interface LessonRedirect {
  status: 302;
  location: string;
  cacheControl: string;
}

/** Never kept: the right address changes when the course is unpublished or published again (decision 0083). */
const REDIRECT_CACHE = "private, no-cache";

/**
 * Where a lesson address must send the browser before any page renders, or null to serve the path as it is (decision
 * 0083). A visible lesson of the course in the path goes to the address `lessonHref` gives it, unless that is the one
 * asked for. The links are built by the same function, so following a redirect never meets another one. An unpublished
 * course's lesson goes to the player, which decides who may open it. Anything else is null, so the page answers its own
 * 404: a draft or a taken-down course (the answer must not tell one from a missing course), a hidden lesson, a lesson
 * of another course and a malformed id. The query string is kept.
 */
export async function findLessonRedirect(options: { db: Db; path: string }): Promise<LessonRedirect | null> {
  const { db, path } = options;
  const player = parsePlayerLessonPath(path);
  const ids = player ?? parsePublicLessonPath(path);
  if (!ids) return null;
  const [lesson] = await listVisiblePlayerLessonsByIds({ db, ids: [ids.lessonId] });
  if (lesson?.courseId !== ids.courseId) return null;
  if (lesson.courseStatus !== "published" && lesson.courseStatus !== "unpublished") return null;
  const href = lessonHref({ courseId: ids.courseId, coursePublished: lesson.courseStatus === "published", lesson });
  if (href === (player ? playerLessonPath(ids) : publicLessonPath(ids))) return null;
  const query = path.includes("?") ? path.slice(path.indexOf("?")).split("#", 1)[0]! : "";
  return { status: 302, location: `${href}${query}`, cacheControl: REDIRECT_CACHE };
}

export interface SitemapEntry {
  /** A path on this site ("/courses/<course id>"). */
  path: string;
  /** Last change, UTC milliseconds; null when unknown (home, catalog). */
  lastModified: number | null;
}

/**
 * The public pages for /sitemap.xml (docs/markdown-lessons.md "SEO"): home, the catalog, the docs pages, the lesson and course format pages, every published course and
 * its document lessons. Video and quiz lessons stay out of search, so they are left out (owner, Dec 24, 2026; decision 0083).
 */
export async function listSitemapEntries(db: Db): Promise<SitemapEntry[]> {
  const [courseRows, lessonRows] = await Promise.all([listPublishedCourseIds(db), listPublicDocumentLessons(db)]);
  return [
    { path: "/", lastModified: null },
    { path: "/courses", lastModified: null },
    { path: "/lesson-format", lastModified: null },
    { path: "/course-format", lastModified: null },
    ...Object.values(DOCS_PAGES).map((page) => ({ path: page.path, lastModified: null })),
    ...courseRows.map((row) => ({ path: courseHref(row.id), lastModified: row.updatedAt })),
    ...lessonRows.map((row) => ({ path: publicLessonPath({ courseId: row.courseId, lessonId: row.id }), lastModified: row.updatedAt })),
  ];
}
