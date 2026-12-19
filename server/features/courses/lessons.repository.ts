import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { lessons } from "#server/db/schema/courses";
import { hiddenSlugFromTitle } from "#shared/courses";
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
  durationSeconds: number;
  videoSource: LessonRow["videoSource"];
  videoRef: string | null;
  documentBody: string | null;
  /** The search snippet (a course file's lesson front matter, M19); left out, it defaults to empty. */
  description?: string;
  now: number;
}

/**
 * Adds the lesson at the end of its section. The two-column key refuses a section of another course. The hidden slug
 * comes from the title (decision 0054); the lesson's address is its id.
 */
export function insertLessonStatement(options: InsertLessonOptions) {
  const { db, id, courseId, sectionId, type, title, durationSeconds, videoSource, videoRef, documentBody, description, now } = options;
  return db.insert(lessons).values({
    id,
    courseId,
    sectionId,
    type,
    title,
    description,
    slug: hiddenSlugFromTitle({ title, fallback: "lesson" }),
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
  /** A new title also rewrites the hidden slug, in the same statement. */
  title?: string;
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
  const slug = fields.title === undefined ? {} : { slug: hiddenSlugFromTitle({ title: fields.title, fallback: "lesson" }) };
  return db
    .update(lessons)
    .set({ ...fields, ...slug, ...move, version: expectedVersion + 1, updatedAt: now })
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
 * Hard delete of every lesson of a course, removed ones too (a draft replaced from a course file, M22). Learner rows on
 * a lesson (progress, quiz tries) restrict it.
 */
export function deleteLessonsOfCourseStatement(options: { db: Db; courseId: string }) {
  const { db, courseId } = options;
  return db.delete(lessons).where(eq(lessons.courseId, courseId));
}
