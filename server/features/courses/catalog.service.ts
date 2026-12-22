import type { CatalogListInput } from "#shared/contracts/catalog";
import { DOCS_PAGES } from "#shared/docs-pages/pages";
import type { Db } from "#server/utils/db";
import type { FileStore } from "#server/utils/file-store";
import { getPublicNames } from "#server/features/authors";
import { toCatalogCategoryView, toCatalogCourseView, toPublicCourseView, toPublicLessonPageView } from "./catalog.mappers";
import { courseHref, parsePlayerLessonPath, parsePublicLessonPath, playerLessonPath, publicLessonPath } from "#shared/utils/lesson-pages";
import {
  findPublishedCourse,
  findPublishedLessonAddress,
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
import { findVisibleLessonContent } from "./player.repository";

// Public catalog, course pages (plan M6) and document lesson pages (M16). Anyone may call these; they read published
// courses only.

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
  /** R2: the document's render tree. */
  files: FileStore;
  courseId: string;
  lessonId: string;
  requestId?: string;
}

/**
 * A document lesson's public page (M16): the visitor view, the same for everyone (decision 0023). 404
 * COURSE_NOT_FOUND for a missing, draft or unpublished course (as on the course page); 404 LESSON_NOT_FOUND for an
 * id that isn't a visible lesson of that course (a lesson of another course included), and for a video or quiz lesson, which have no public page (their address
 * is a 302 to the player: findLessonRedirect, wired as server/middleware/25.lesson-addresses.ts).
 */
export async function getPublicLesson(options: GetPublicLessonOptions) {
  const { db, files, courseId, lessonId, requestId } = options;
  const course = await findPublishedCourse({ db, id: courseId });
  if (!course) throw courseNotFoundError();
  const outline = buildOutline(await listVisibleLessonsOfCourse({ db, courseId: course.id }));
  // Only this course's outline is searched, so a lesson of another course is not found.
  const listed = outline.sections.flatMap((section) => section.lessons).find((lesson) => lesson.id === lessonId);
  if (listed?.type !== "document") throw lessonNotFoundError();
  // Read with the same visibility SQL; undefined only if the lesson was removed between the two reads.
  const row = await findVisibleLessonContent({ db, courseId: course.id, lessonId: listed.id });
  if (row?.type !== "document" || row.documentBody === null) throw lessonNotFoundError();
  const document = await loadDocumentTree({ files, lessonId: row.id, version: row.version, markdown: row.documentBody, requestId });
  return toPublicLessonPageView({
    course,
    outline,
    lesson: { ...listed, description: row.description, hasPdf: row.pdfKey !== null },
    document,
  });
}

export interface LessonRedirect {
  status: 301 | 302;
  location: string;
  /**
   * The redirect's Cache-Control. A 301 may be kept by a browser for good; an hour bounds it, so an address that
   * changes meaning (the course is unpublished, the player then serves the document) recovers. The 302 is never kept
   * by a shared cache.
   */
  cacheControl: string;
}

const PERMANENT_REDIRECT_CACHE = "public, max-age=3600";
const TEMPORARY_REDIRECT_CACHE = "private, no-cache";

/**
 * Where a lesson address must send the browser before any page renders (M16), or null to serve the path as it is:
 * - `/learn/<course id>/<lesson id>` of a document in a published course: 301 to its public page. A document in a
 *   course that isn't published still opens in the player.
 * - `/courses/<course id>/<lesson id>` of a video or quiz lesson: 302 to its player address, so the ad page never
 *   renders for it (decision 0037). A 302: the player address is noindex, never the lesson's lasting public address.
 * The query string is kept. Only well-formed paths are looked up (shared/utils/lesson-pages.ts), and the lesson must
 * belong to the course in the path. Ids never change, so there are no rename redirects (decision 0054).
 */
export async function findLessonRedirect(options: { db: Db; path: string }): Promise<LessonRedirect | null> {
  const { db, path } = options;
  const query = path.includes("?") ? path.slice(path.indexOf("?")).split("#", 1)[0]! : "";
  const player = parsePlayerLessonPath(path);
  if (player) {
    const lesson = await findPublishedLessonAddress({ db, ...player });
    if (lesson?.type !== "document") return null;
    return {
      status: 301,
      location: `${publicLessonPath(player)}${query}`,
      cacheControl: PERMANENT_REDIRECT_CACHE,
    };
  }
  const page = parsePublicLessonPath(path);
  if (page) {
    const lesson = await findPublishedLessonAddress({ db, ...page });
    if (!lesson || lesson.type === "document") return null;
    return {
      status: 302,
      location: `${playerLessonPath(page)}${query}`,
      cacheControl: TEMPORARY_REDIRECT_CACHE,
    };
  }
  return null;
}

export interface SitemapEntry {
  /** A path on this site ("/courses/<course id>"). */
  path: string;
  /** Last change, UTC milliseconds; null when unknown (home, catalog). */
  lastModified: number | null;
}

/**
 * The public pages for /sitemap.xml (docs/markdown-lessons.md "SEO"): home, the catalog, the docs pages, the lesson and course format pages, every published course and
 * its document lessons. Video and quiz lessons are left out: their public address is a redirect to the noindex player.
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
