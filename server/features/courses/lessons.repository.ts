import { and, asc, eq, inArray, sql } from "drizzle-orm";
import type { lessons } from "#server/db/schema/courses";
import { hiddenSlugFromTitle } from "#shared/courses";
import type { Db } from "#server/utils/db";
import { LIVE_CONTENT, lessonIsLive, lessonRemovedAt } from "./content-target";
import type { ContentTarget } from "./content-target";

// Reads run; writes return statements for runBatch. Every function takes the content target (live or a course's
// update, decision 0059). Writes to a live lesson only touch live ones (removed_at null); update rows are never removed.

/** A lesson row; an update row reads with removedAt null. */
export type LessonRow = typeof lessons.$inferSelect;

function lessonFields(target: ContentTarget) {
  const table = target.lessons;
  return {
    id: table.id,
    courseId: table.courseId,
    sectionId: table.sectionId,
    type: table.type,
    title: table.title,
    sortOrder: table.sortOrder,
    durationSeconds: table.durationSeconds,
    videoSource: table.videoSource,
    videoRef: table.videoRef,
    slug: table.slug,
    description: table.description,
    documentBody: table.documentBody,
    pdfKey: table.pdfKey,
    removedAt: lessonRemovedAt(target),
    version: table.version,
    createdAt: table.createdAt,
    updatedAt: table.updatedAt,
  };
}

function summaryFields(target: ContentTarget) {
  const table = target.lessons;
  return {
    id: table.id,
    sectionId: table.sectionId,
    type: table.type,
    title: table.title,
    durationSeconds: table.durationSeconds,
    pdfKey: table.pdfKey,
    version: table.version,
  };
}

export type LessonSummaryRow = Pick<LessonRow, "id" | "sectionId" | "type" | "title" | "durationSeconds" | "pdfKey" | "version">;

/** The course's live lessons in order, without document bodies. */
export function listLiveLessonSummaries(options: { db: Db; target: ContentTarget; courseId: string }): Promise<LessonSummaryRow[]> {
  const { db, target, courseId } = options;
  const table = target.lessons;
  return db
    .select(summaryFields(target))
    .from(table)
    .where(and(eq(table.courseId, courseId), lessonIsLive(target)))
    .orderBy(asc(table.sortOrder), asc(table.id))
    .all();
}

/** The course's live lessons, whole rows, in position order (an update's review and publish). */
export function listLiveLessonsOfCourse(options: { db: Db; target: ContentTarget; courseId: string }): Promise<LessonRow[]> {
  const { db, target, courseId } = options;
  const table = target.lessons;
  return db
    .select(lessonFields(target))
    .from(table)
    .where(and(eq(table.courseId, courseId), lessonIsLive(target)))
    .orderBy(asc(table.sortOrder), asc(table.id))
    .all();
}

/** The section's live lesson ids in order. */
export function listLiveLessonIdsOfSection(options: { db: Db; target: ContentTarget; sectionId: string }) {
  const { db, target, sectionId } = options;
  const table = target.lessons;
  return db
    .select({ id: table.id })
    .from(table)
    .where(and(eq(table.sectionId, sectionId), lessonIsLive(target)))
    .orderBy(asc(table.sortOrder), asc(table.id))
    .all();
}

function fileFields(target: ContentTarget) {
  const table = target.lessons;
  return { id: table.id, version: table.version, pdfKey: table.pdfKey, documentBody: table.documentBody };
}

export interface LessonFiles {
  id: string;
  version: number;
  pdfKey: string | null;
  documentBody: string | null;
}

/** Files of every lesson in a section, removed ones too (for deleting them from R2 with the section). */
export function listLessonFilesOfSection(options: { db: Db; target: ContentTarget; sectionId: string }): Promise<LessonFiles[]> {
  const { db, target, sectionId } = options;
  return db.select(fileFields(target)).from(target.lessons).where(eq(target.lessons.sectionId, sectionId)).all();
}

/** Files of every lesson in a course, removed ones too (for deleting them from R2 with the course). */
export function listLessonFilesOfCourse(options: { db: Db; target: ContentTarget; courseId: string }): Promise<LessonFiles[]> {
  const { db, target, courseId } = options;
  return db.select(fileFields(target)).from(target.lessons).where(eq(target.lessons.courseId, courseId)).all();
}

/** Files of these lessons, removed ones too, by lesson id (the daily job's unsaved upload check). */
export async function listLessonFilesByIds(options: { db: Db; target: ContentTarget; ids: string[] }): Promise<LessonFiles[]> {
  const { db, target, ids } = options;
  if (ids.length === 0) return [];
  return db.select(fileFields(target)).from(target.lessons).where(inArray(target.lessons.id, ids)).all();
}

export function findLesson(options: { db: Db; target: ContentTarget; id: string }): Promise<LessonRow | undefined> {
  const { db, target, id } = options;
  return db.select(lessonFields(target)).from(target.lessons).where(eq(target.lessons.id, id)).get();
}

interface NextSortOrderOptions {
  target: ContentTarget;
  sectionId: string;
}

function nextSortOrder(options: NextSortOrderOptions) {
  const { target, sectionId } = options;
  const table = target.lessons;
  return sql<number>`(select coalesce(max(${table.sortOrder}) + 1, 0) from ${table} where ${table.sectionId} = ${sectionId})`;
}

export interface InsertLessonOptions {
  db: Db;
  target: ContentTarget;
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
  /** The R2 key of a PDF the lesson already has (a course file replacing a published course keeps a matched lesson's, M23). */
  pdfKey?: string | null;
  now: number;
}

/**
 * Adds the lesson at the end of its section. The two-column key refuses a section of another course. The hidden slug
 * comes from the title (decision 0054); the lesson's address is its id.
 */
export function insertLessonStatement(options: InsertLessonOptions) {
  const { db, target, id, courseId, sectionId, type, title, durationSeconds, videoSource, videoRef, documentBody, description, pdfKey, now } = options;
  return db.insert(target.lessons).values({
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
    pdfKey,
    sortOrder: nextSortOrder({ target, sectionId }),
    createdAt: now,
    updatedAt: now,
  });
}

/**
 * Marks a quiz lesson changed. Guarded for one row, it proves inside the batch that the lesson is a live quiz
 * lesson of this course (used when a question is added to it).
 */
export function touchLiveQuizLessonStatement(options: { db: Db; target: ContentTarget; id: string; courseId: string; now: number }) {
  const { db, target, id, courseId, now } = options;
  const table = target.lessons;
  return db
    .update(table)
    .set({ updatedAt: now })
    .where(and(eq(table.id, id), eq(table.courseId, courseId), eq(table.type, "quiz"), lessonIsLive(target)));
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
  target: ContentTarget;
  id: string;
  expectedVersion: number;
  changes: LessonChanges;
  now: number;
}

/** Changes one live row only if the version still matches. */
export function updateLessonStatement(options: UpdateLessonOptions) {
  const { db, target, id, expectedVersion, changes, now } = options;
  const table = target.lessons;
  const { moveToSectionId, ...fields } = changes;
  const move = moveToSectionId === undefined ? {} : { sectionId: moveToSectionId, sortOrder: nextSortOrder({
    target,
    sectionId: moveToSectionId,
  }) };
  const slug = fields.title === undefined ? {} : { slug: hiddenSlugFromTitle({ title: fields.title, fallback: "lesson" }) };
  return db
    .update(table)
    .set({ ...fields, ...slug, ...move, version: expectedVersion + 1, updatedAt: now })
    .where(and(eq(table.id, id), eq(table.version, expectedVersion), lessonIsLive(target)));
}

export interface SetLessonOrderOptions {
  db: Db;
  target: ContentTarget;
  id: string;
  sectionId: string;
  sortOrder: number;
}

export function setLessonOrderStatement(options: SetLessonOrderOptions) {
  const { db, target, id, sectionId, sortOrder } = options;
  const table = target.lessons;
  return db
    .update(table)
    .set({ sortOrder })
    .where(and(eq(table.id, id), eq(table.sectionId, sectionId), lessonIsLive(target)));
}

export interface PlaceLessonOptions {
  db: Db;
  target: ContentTarget;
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
  const { db, target, id, courseId, sectionId, sortOrder } = options;
  const table = target.lessons;
  return db
    .update(table)
    .set({ sectionId, sortOrder })
    .where(and(eq(table.id, id), eq(table.courseId, courseId), lessonIsLive(target)));
}

export interface LessonVersionOptions {
  db: Db;
  target: ContentTarget;
  id: string;
  expectedVersion: number;
}

/** Hard delete. Learner rows on a live lesson restrict it. */
export function deleteLessonStatement(options: LessonVersionOptions) {
  const { db, target, id, expectedVersion } = options;
  const table = target.lessons;
  return db.delete(table).where(and(eq(table.id, id), eq(table.version, expectedVersion), lessonIsLive(target)));
}

/** Live lessons only: an update row is deleted instead. */
export function softRemoveLessonStatement(options: Omit<LessonVersionOptions, "target"> & { now: number }) {
  const { db, id, expectedVersion, now } = options;
  const table = LIVE_CONTENT.lessons;
  return db
    .update(table)
    .set({ removedAt: now, version: expectedVersion + 1, updatedAt: now })
    .where(and(eq(table.id, id), eq(table.version, expectedVersion), lessonIsLive(LIVE_CONTENT)));
}

/** Removes every live lesson of a live section, with the section's own soft remove. */
export function softRemoveLessonsOfSectionStatement(options: { db: Db; sectionId: string; now: number }) {
  const { db, sectionId, now } = options;
  const table = LIVE_CONTENT.lessons;
  return db
    .update(table)
    .set({ removedAt: now, version: sql`${table.version} + 1`, updatedAt: now })
    .where(and(eq(table.sectionId, sectionId), lessonIsLive(LIVE_CONTENT)));
}

/**
 * Hard delete of every lesson of a course, removed ones too (a draft replaced from a course file, M22; an update
 * replaced from one, M23). Learner rows on a live lesson (progress, quiz tries) restrict it.
 */
export function deleteLessonsOfCourseStatement(options: { db: Db; target: ContentTarget; courseId: string }) {
  const { db, target, courseId } = options;
  return db.delete(target.lessons).where(eq(target.lessons.courseId, courseId));
}
