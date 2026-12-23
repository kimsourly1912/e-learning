import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import { isActiveAuthorSql } from "#server/auth/account-rows";
import { categories, courses, lessons, questions, sections } from "#server/db/schema/courses";
import type { Db } from "#server/utils/db";

// Public reads for the catalog and course pages (plan M6). Reads only, and only published courses: a draft or an
// unpublished course never leaves this file, nor (M28) one the admin took down or one whose owner was revoked or
// suspended. Never selects question content or answers: questions are only counted
// (test/unit/answer-keys.test.ts).

/**
 * SQL that is true for a lesson a learner can open: live, in a live section, and not a quiz lesson without a live
 * question (the owner's rule of 2026-12-11, plan M8). The catalog's counts and the course outline both use it, so
 * they always agree. Needs `sections` joined on the lesson's section.
 */
export function visibleLessonSql(): SQL | undefined {
  return and(
    isNull(lessons.removedAt),
    isNull(sections.removedAt),
    sql`(${lessons.type} <> 'quiz' or exists (select 1 from ${questions} where ${questions.lessonId} = ${lessons.id} and ${questions.removedAt} is null))`,
  );
}

/**
 * SQL that is true for a course anyone may see (M28, decision 0068): published, not taken down, and its owner is an active
 * author who isn't suspended. Every read in this file has it.
 */
const publishedCourse = and(eq(courses.status, "published"), isNull(courses.takenDownAt), isActiveAuthorSql(courses.ownerId));

export interface ListPublishedCoursesOptions {
  db: Db;
  /** Only this category's courses. */
  categorySlug?: string;
  /** Only titles that contain this text, ignoring case of ASCII letters. Not a LIKE pattern (decision 0022). */
  search?: string;
}

/** Published courses with their category, newest first publish first. */
export function listPublishedCourseRows(options: ListPublishedCoursesOptions) {
  const { db, categorySlug, search } = options;
  return db
    .select({
      id: courses.id,
      title: courses.title,
      summary: courses.summary,
      coverKey: courses.coverKey,
      ownerId: courses.ownerId,
      categoryName: categories.name,
      categorySlug: categories.slug,
    })
    .from(courses)
    .innerJoin(categories, eq(categories.id, courses.categoryId))
    .where(
      and(
        publishedCourse,
        categorySlug === undefined ? undefined : eq(categories.slug, categorySlug),
        // instr is a plain substring search: '%' and '_' match only themselves, and there is no pattern length cap
        // (D1 caps LIKE patterns at 50 bytes, which 40 non-Latin characters pass).
        search === undefined ? undefined : sql`instr(lower(${courses.title}), lower(${search})) > 0`,
      ),
    )
    .orderBy(desc(courses.publishedAt), desc(courses.id))
    .all();
}

export type PublishedCourseRow = Awaited<ReturnType<typeof listPublishedCourseRows>>[number];

/** Categories that hold at least one published course, in the author's order. */
export function listCategoriesWithPublishedCourses(db: Db) {
  return db
    .selectDistinct({ name: categories.name, slug: categories.slug, sortOrder: categories.sortOrder })
    .from(categories)
    .innerJoin(courses, eq(courses.categoryId, categories.id))
    .where(publishedCourse)
    .orderBy(asc(categories.sortOrder), asc(categories.name))
    .all();
}

/** Visible lesson count and total seconds per published course. Courses with no visible lesson are left out. */
export function listVisibleLessonTotals(db: Db) {
  return db
    .select({
      courseId: lessons.courseId,
      lessonCount: sql<number>`count(*)`,
      estimatedSeconds: sql<number>`coalesce(sum(${lessons.durationSeconds}), 0)`,
    })
    .from(lessons)
    .innerJoin(sections, eq(sections.id, lessons.sectionId))
    .innerJoin(courses, eq(courses.id, lessons.courseId))
    .where(and(publishedCourse, visibleLessonSql()))
    .groupBy(lessons.courseId)
    .all();
}

/** A published course by id, with its category; undefined for a missing, draft or unpublished course. */
export function findPublishedCourse(options: { db: Db; id: string }) {
  const { db, id } = options;
  return db
    .select({
      id: courses.id,
      title: courses.title,
      summary: courses.summary,
      description: courses.description,
      coverKey: courses.coverKey,
      examEnabled: courses.examEnabled,
      ownerId: courses.ownerId,
      categoryName: categories.name,
      categorySlug: categories.slug,
    })
    .from(courses)
    .innerJoin(categories, eq(categories.id, courses.categoryId))
    .where(and(eq(courses.id, id), publishedCourse))
    .get();
}

export type PublicCourseRow = NonNullable<Awaited<ReturnType<typeof findPublishedCourse>>>;

/** The course's visible lessons with their section, in outline order (section order, then lesson order). */
export function listVisibleLessonsOfCourse(options: { db: Db; courseId: string }) {
  const { db, courseId } = options;
  return db
    .select({
      id: lessons.id,
      type: lessons.type,
      title: lessons.title,
      durationSeconds: lessons.durationSeconds,
      sectionId: sections.id,
      sectionTitle: sections.title,
    })
    .from(lessons)
    .innerJoin(sections, eq(sections.id, lessons.sectionId))
    .where(and(eq(lessons.courseId, courseId), visibleLessonSql()))
    .orderBy(asc(sections.sortOrder), asc(sections.id), asc(lessons.sortOrder), asc(lessons.id))
    .all();
}

export type VisibleLessonRow = Awaited<ReturnType<typeof listVisibleLessonsOfCourse>>[number];

export interface PublishedLessonAddressOptions {
  db: Db;
  courseId: string;
  lessonId: string;
}

/**
 * A visible lesson of this published course (the lesson must belong to it), with its type: what the address redirects
 * need before a page renders (M16). One query. Undefined for anything else.
 */
export function findPublishedLessonAddress(options: PublishedLessonAddressOptions) {
  const { db, courseId, lessonId } = options;
  return db
    .select({ id: lessons.id, type: lessons.type })
    .from(lessons)
    .innerJoin(sections, eq(sections.id, lessons.sectionId))
    .innerJoin(courses, eq(courses.id, lessons.courseId))
    .where(and(eq(lessons.id, lessonId), eq(lessons.courseId, courseId), publishedCourse, visibleLessonSql()))
    .get();
}

/** Published courses' ids and last change, newest publish first (the sitemap). */
export function listPublishedCourseIds(db: Db) {
  return db
    .select({ id: courses.id, updatedAt: courses.updatedAt })
    .from(courses)
    .where(publishedCourse)
    .orderBy(desc(courses.publishedAt), desc(courses.id))
    .all();
}

/** Visible document lessons of published courses with their ids and last change, in outline order (the sitemap). */
export function listPublicDocumentLessons(db: Db) {
  return db
    .select({ courseId: courses.id, id: lessons.id, updatedAt: lessons.updatedAt })
    .from(lessons)
    .innerJoin(sections, eq(sections.id, lessons.sectionId))
    .innerJoin(courses, eq(courses.id, lessons.courseId))
    .where(and(publishedCourse, eq(lessons.type, "document"), visibleLessonSql()))
    .orderBy(desc(courses.publishedAt), desc(courses.id), asc(sections.sortOrder), asc(sections.id), asc(lessons.sortOrder), asc(lessons.id))
    .all();
}
