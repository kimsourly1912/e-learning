import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { courses, lessons } from "#server/db/schema/courses";
import type { Db } from "#server/utils/db";

// Reads run; writes return statements for runBatch. Writes to a lesson only touch live ones (removed_at null).

export type LessonRow = typeof lessons.$inferSelect;

const summaryColumns = {
  id: lessons.id,
  sectionId: lessons.sectionId,
  type: lessons.type,
  title: lessons.title,
  durationSeconds: lessons.durationSeconds,
  pdfKey: lessons.pdfKey,
  version: lessons.version,
};

export type LessonSummaryRow = { [K in keyof typeof summaryColumns]: LessonRow[K] };

/** The course's live lessons in order, without document bodies. */
export function listLiveLessonSummaries(options: { db: Db; courseId: string }) {
  const { db, courseId } = options;
  return db
    .select(summaryColumns)
    .from(lessons)
    .where(and(eq(lessons.courseId, courseId), isNull(lessons.removedAt)))
    .orderBy(asc(lessons.sortOrder), asc(lessons.id))
    .all();
}

/** The section's live lesson ids in order. */
export function listLiveLessonIdsOfSection(options: { db: Db; sectionId: string }) {
  const { db, sectionId } = options;
  return db
    .select({ id: lessons.id })
    .from(lessons)
    .where(and(eq(lessons.sectionId, sectionId), isNull(lessons.removedAt)))
    .orderBy(asc(lessons.sortOrder), asc(lessons.id))
    .all();
}

const fileColumns = { id: lessons.id, version: lessons.version, pdfKey: lessons.pdfKey, documentBody: lessons.documentBody };

/** Files of every lesson in a section, removed ones too (for deleting them from R2 with the section). */
export function listLessonFilesOfSection(options: { db: Db; sectionId: string }) {
  const { db, sectionId } = options;
  return db.select(fileColumns).from(lessons).where(eq(lessons.sectionId, sectionId)).all();
}

/** Files of every lesson in a course, removed ones too (for deleting them from R2 with the course). */
export function listLessonFilesOfCourse(options: { db: Db; courseId: string }) {
  const { db, courseId } = options;
  return db.select(fileColumns).from(lessons).where(eq(lessons.courseId, courseId)).all();
}

/** Files of these lessons, removed ones too, by lesson id (the daily job's unsaved upload check). */
export async function listLessonFilesByIds(options: { db: Db; ids: string[] }) {
  const { db, ids } = options;
  if (ids.length === 0) return [];
  return db.select(fileColumns).from(lessons).where(inArray(lessons.id, ids)).all();
}

/** Every slug in the course, removed lessons too (an old address must never point at another lesson). */
export function listLessonSlugsOfCourse(options: { db: Db; courseId: string }) {
  const { db, courseId } = options;
  return db.select({ slug: lessons.slug }).from(lessons).where(eq(lessons.courseId, courseId)).all();
}

export function findLesson(options: { db: Db; id: string }) {
  const { db, id } = options;
  return db.select().from(lessons).where(eq(lessons.id, id)).get();
}

function nextSortOrder(sectionId: string) {
  return sql<number>`(select coalesce(max(${lessons.sortOrder}) + 1, 0) from ${lessons} where ${lessons.sectionId} = ${sectionId})`;
}

export interface InsertLessonOptions {
  db: Db;
  id: string;
  courseId: string;
  sectionId: string;
  type: LessonRow["type"];
  title: string;
  slug: string;
  durationSeconds: number;
  videoSource: LessonRow["videoSource"];
  videoRef: string | null;
  documentBody: string | null;
  now: number;
}

/**
 * Adds the lesson at the end of its section. The two-column key refuses a section of another course. A lesson added to
 * a published course is public at once, so its slug is locked in the same statement (decision 0047): the course's
 * status is read inside the SQL, so a publish in another request can't slip between a read and this write.
 */
export function insertLessonStatement(options: InsertLessonOptions) {
  const { db, id, courseId, sectionId, type, title, slug, durationSeconds, videoSource, videoRef, documentBody, now } = options;
  return db.insert(lessons).values({
    id,
    courseId,
    sectionId,
    type,
    title,
    slug,
    slugLockedAt: sql<number | null>`(select case when ${courses.status} = 'published' then ${now} end from ${courses} where ${courses.id} = ${courseId})`,
    durationSeconds,
    videoSource,
    videoRef,
    documentBody,
    sortOrder: nextSortOrder(sectionId),
    createdAt: now,
    updatedAt: now,
  });
}

/**
 * Marks a quiz lesson changed. Guarded for one row, it proves inside the batch that the lesson is a live quiz
 * lesson of this course (used when a question is added to it).
 */
export function touchLiveQuizLessonStatement(options: { db: Db; id: string; courseId: string; now: number }) {
  const { db, id, courseId, now } = options;
  return db
    .update(lessons)
    .set({ updatedAt: now })
    .where(and(eq(lessons.id, id), eq(lessons.courseId, courseId), eq(lessons.type, "quiz"), isNull(lessons.removedAt)));
}

export interface LessonChanges {
  title?: string;
  slug?: string;
  description?: string;
  durationSeconds?: number;
  videoSource?: LessonRow["videoSource"];
  videoRef?: string;
  documentBody?: string;
  pdfKey?: string | null;
  /** Moves the lesson to the end of this section (of the same course). */
  moveToSectionId?: string;
}

export interface UpdateLessonOptions {
  db: Db;
  id: string;
  expectedVersion: number;
  changes: LessonChanges;
  now: number;
}

/** Changes one live row only if the version still matches. */
export function updateLessonStatement(options: UpdateLessonOptions) {
  const { db, id, expectedVersion, changes, now } = options;
  const { moveToSectionId, ...fields } = changes;
  const move = moveToSectionId === undefined ? {} : { sectionId: moveToSectionId, sortOrder: nextSortOrder(moveToSectionId) };
  return db
    .update(lessons)
    .set({ ...fields, ...move, version: expectedVersion + 1, updatedAt: now })
    .where(and(eq(lessons.id, id), eq(lessons.version, expectedVersion), isNull(lessons.removedAt)));
}

export interface SetLessonOrderOptions {
  db: Db;
  id: string;
  sectionId: string;
  sortOrder: number;
}

export function setLessonOrderStatement(options: SetLessonOrderOptions) {
  const { db, id, sectionId, sortOrder } = options;
  return db
    .update(lessons)
    .set({ sortOrder })
    .where(and(eq(lessons.id, id), eq(lessons.sectionId, sectionId), isNull(lessons.removedAt)));
}

export interface PlaceLessonOptions {
  db: Db;
  id: string;
  courseId: string;
  sectionId: string;
  sortOrder: number;
}

/**
 * Puts a live lesson of the course at a place in a section, which may be another one (the reorder board). The
 * lesson's version stays: its content did not change, and a tab editing it must not get a conflict for a move.
 */
export function placeLessonStatement(options: PlaceLessonOptions) {
  const { db, id, courseId, sectionId, sortOrder } = options;
  return db
    .update(lessons)
    .set({ sectionId, sortOrder })
    .where(and(eq(lessons.id, id), eq(lessons.courseId, courseId), isNull(lessons.removedAt)));
}

export interface LessonVersionOptions {
  db: Db;
  id: string;
  expectedVersion: number;
}

/** Hard delete. Learner rows on the lesson (later) restrict it. */
export function deleteLessonStatement(options: LessonVersionOptions) {
  const { db, id, expectedVersion } = options;
  return db
    .delete(lessons)
    .where(and(eq(lessons.id, id), eq(lessons.version, expectedVersion), isNull(lessons.removedAt)));
}

export function softRemoveLessonStatement(options: LessonVersionOptions & { now: number }) {
  const { db, id, expectedVersion, now } = options;
  return db
    .update(lessons)
    .set({ removedAt: now, version: expectedVersion + 1, updatedAt: now })
    .where(and(eq(lessons.id, id), eq(lessons.version, expectedVersion), isNull(lessons.removedAt)));
}

/** Removes every live lesson of a section, with the section's own soft remove. */
export function softRemoveLessonsOfSectionStatement(options: { db: Db; sectionId: string; now: number }) {
  const { db, sectionId, now } = options;
  return db
    .update(lessons)
    .set({ removedAt: now, version: sql`${lessons.version} + 1`, updatedAt: now })
    .where(and(eq(lessons.sectionId, sectionId), isNull(lessons.removedAt)));
}

/**
 * Locks the slug of every live lesson of the course that isn't locked yet (decision 0047). Put in the publish batch:
 * from then on the lessons are public at /courses/<course>/<lesson>. The version is left as it is, so an open author
 * tab keeps working; a slug change from it is refused with 409 SLUG_LOCKED (the service, then the trigger).
 */
export function lockLessonSlugsOfCourseStatement(options: { db: Db; courseId: string; now: number }) {
  const { db, courseId, now } = options;
  return db
    .update(lessons)
    .set({ slugLockedAt: now })
    .where(and(eq(lessons.courseId, courseId), isNull(lessons.removedAt), isNull(lessons.slugLockedAt)));
}
