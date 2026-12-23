import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import type { AnyColumn, SQL } from "drizzle-orm";
import { isActiveAuthorSql } from "#server/auth/account-rows";
import { courses, lessons, sections } from "#server/db/schema/courses";
import type { Db } from "#server/utils/db";
import { visibleLessonSql } from "./catalog.repository";
import type { CourseRow } from "./courses.repository";

// Reads for the lesson player (plan M8). Unlike the catalog these return courses in any status: whether a learner
// may open one (published, or unpublished and already started, or its owner's preview) is decided by the
// progress feature, which knows who started what. Lessons are always the visible ones only (live, in a live
// section, not a quiz without a live question), the same SQL as the catalog, so the outline, the finish rule and
// the percent done all agree. Never selects question content or answers (test/unit/answer-keys.test.ts).

/**
 * A course's status as learners meet it (M28, decision 0068). `taken_down`: nobody but the owner's preview, whoever
 * started it. A published course of a revoked or suspended author counts as `unpublished`: who started it finishes it.
 */
export type LearnerCourseStatus = CourseRow["status"] | "taken_down";

/** The one place that decides LearnerCourseStatus: every learner read of a course outside the catalog selects it. */
export const learnerCourseStatusSql = sql<LearnerCourseStatus>`case
  when ${courses.takenDownAt} is not null then 'taken_down'
  when ${courses.status} = 'published' and not ${isActiveAuthorSql(courses.ownerId)} then 'unpublished'
  else ${courses.status} end`;

const playerCourseColumns = {
  id: courses.id,
  ownerId: courses.ownerId,
  title: courses.title,
  status: learnerCourseStatusSql,
  coverKey: courses.coverKey,
  examQuestionsPerTry: courses.examQuestionsPerTry,
  examEnabled: courses.examEnabled,
};

export function findPlayerCourseById(options: { db: Db; id: string }) {
  const { db, id } = options;
  return db.select(playerCourseColumns).from(courses).where(eq(courses.id, id)).get();
}

/**
 * SQL that is true while the course isn't taken down (M28) and its exam is on (`enabled`) or off (M21), for a statement of
 * another feature's batch.
 * The course is an id, or a column of that statement.
 */
export function examSwitchSql(options: { courseId: string | AnyColumn; enabled: boolean }): SQL {
  const { courseId, enabled } = options;
  return sql`exists (select 1 from ${courses} where ${courses.id} = ${courseId} and ${courses.examEnabled} = ${enabled ? 1 : 0} and ${isNull(courses.takenDownAt)})`;
}

export type PlayerCourseRow = NonNullable<Awaited<ReturnType<typeof findPlayerCourseById>>>;

/** Courses by id, any status, taken-down ones too. The caller keeps the list under D1's 100 bound parameters. */
export function listPlayerCoursesByIds(options: { db: Db; ids: string[] }) {
  const { db, ids } = options;
  if (ids.length === 0) return Promise.resolve([]);
  return db.select(playerCourseColumns).from(courses).where(inArray(courses.id, ids)).all();
}

/**
 * Visible lesson ids of these courses (the finish rule's lessons), in outline order within each course. The caller
 * keeps the list under 100 ids.
 */
export function listVisibleLessonIdsOfCourses(options: { db: Db; courseIds: string[] }) {
  const { db, courseIds } = options;
  if (courseIds.length === 0) return Promise.resolve([]);
  return db
    .select({ id: lessons.id, courseId: lessons.courseId, type: lessons.type })
    .from(lessons)
    .innerJoin(sections, eq(sections.id, lessons.sectionId))
    .where(and(inArray(lessons.courseId, courseIds), visibleLessonSql()))
    .orderBy(asc(lessons.courseId), asc(sections.sortOrder), asc(sections.id), asc(lessons.sortOrder), asc(lessons.id))
    .all();
}

/**
 * Visible lessons by id with their course's status and owner, for progress writes (heartbeat, mark as complete, carryover).
 * A removed lesson, one in a removed section and an empty quiz are not returned. The caller keeps the list under
 * 100 ids.
 */
export function listVisiblePlayerLessonsByIds(options: { db: Db; ids: string[] }) {
  const { db, ids } = options;
  if (ids.length === 0) return Promise.resolve([]);
  return db
    .select({
      id: lessons.id,
      courseId: lessons.courseId,
      type: lessons.type,
      durationSeconds: lessons.durationSeconds,
      courseStatus: learnerCourseStatusSql,
      courseOwnerId: courses.ownerId,
    })
    .from(lessons)
    .innerJoin(sections, eq(sections.id, lessons.sectionId))
    .innerJoin(courses, eq(courses.id, lessons.courseId))
    .where(and(inArray(lessons.id, ids), visibleLessonSql()))
    .all();
}

export type VisiblePlayerLessonRow = Awaited<ReturnType<typeof listVisiblePlayerLessonsByIds>>[number];

/** One visible lesson of a course with its content (video, document, PDF key). Undefined if not visible. */
export function findVisibleLessonContent(options: { db: Db; courseId: string; lessonId: string }) {
  const { db, courseId, lessonId } = options;
  return db
    .select({
      id: lessons.id,
      type: lessons.type,
      videoSource: lessons.videoSource,
      videoRef: lessons.videoRef,
      documentBody: lessons.documentBody,
      description: lessons.description,
      pdfKey: lessons.pdfKey,
      version: lessons.version,
    })
    .from(lessons)
    .innerJoin(sections, eq(sections.id, lessons.sectionId))
    .where(and(eq(lessons.id, lessonId), eq(lessons.courseId, courseId), visibleLessonSql()))
    .get();
}

export type VisibleLessonContentRow = NonNullable<Awaited<ReturnType<typeof findVisibleLessonContent>>>;

/** Section titles by id, removed sections too: an old exam try's section scores still name them (M10). */
export function listSectionTitlesByIds(options: { db: Db; ids: string[] }) {
  const { db, ids } = options;
  if (ids.length === 0) return Promise.resolve([]);
  return db
    .select({ id: sections.id, title: sections.title, sortOrder: sections.sortOrder })
    .from(sections)
    .where(inArray(sections.id, ids))
    .all();
}
