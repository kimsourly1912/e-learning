import type { CatalogListInput } from "#shared/contracts/catalog";
import type { Db } from "#server/utils/db";
import { toCatalogCategoryView, toCatalogCourseView, toPublicCourseView } from "./catalog.mappers";
import {
  findPublishedCourseBySlug,
  listCategoriesWithPublishedCourses,
  listPublishedCourseRows,
  listVisibleLessonTotals,
  listVisibleLessonsOfCourse,
} from "./catalog.repository";
import { buildOutline } from "./catalog.rules";
import { courseNotFoundError } from "./courses.errors";

// Public catalog and course pages (plan M6). Anyone may call these; they read published courses only.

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
  const totalsByCourse = new Map(totals.map((row) => [row.courseId, row]));
  return {
    categories: categoryRows.map(toCatalogCategoryView),
    courses: courseRows.map((course) => {
      const total = totalsByCourse.get(course.id);
      return toCatalogCourseView({ course, lessonCount: total?.lessonCount ?? 0, estimatedSeconds: total?.estimatedSeconds ?? 0 });
    }),
  };
}

/**
 * A published course's public page by slug. 404 COURSE_NOT_FOUND for a missing, draft or unpublished one, the same
 * for each, so a visitor can't tell a draft's slug from a free one. (M8 opens unpublished courses to learners who
 * started them, on the lesson pages.)
 */
export async function getPublicCourse(options: { db: Db; slug: string }) {
  const { db, slug } = options;
  const course = await findPublishedCourseBySlug({ db, slug });
  if (!course) throw courseNotFoundError();
  const lessons = await listVisibleLessonsOfCourse({ db, courseId: course.id });
  return toPublicCourseView({ course, outline: buildOutline(lessons) });
}
