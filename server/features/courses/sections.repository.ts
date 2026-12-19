import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { sections } from "#server/db/schema/courses";
import type { Db } from "#server/utils/db";
import { examPoolStaysValidSql } from "./questions.repository";

// Reads run; writes return statements for runBatch. Writes to a section only touch live ones (removed_at null).

export type SectionRow = typeof sections.$inferSelect;

/** The course's live sections in order. */
export function listLiveSections(options: { db: Db; courseId: string }) {
  const { db, courseId } = options;
  return db
    .select()
    .from(sections)
    .where(and(eq(sections.courseId, courseId), isNull(sections.removedAt)))
    .orderBy(asc(sections.sortOrder), asc(sections.id))
    .all();
}

export function findSection(options: { db: Db; id: string }) {
  const { db, id } = options;
  return db.select().from(sections).where(eq(sections.id, id)).get();
}

export interface InsertSectionOptions {
  db: Db;
  id: string;
  courseId: string;
  title: string;
  now: number;
}

/** Adds the section at the end of the course (the foreign key refuses a missing course). */
export function insertSectionStatement(options: InsertSectionOptions) {
  const { db, id, courseId, title, now } = options;
  const nextSortOrder = sql<number>`(select coalesce(max(${sections.sortOrder}) + 1, 0) from ${sections} where ${sections.courseId} = ${courseId})`;
  return db.insert(sections).values({ id, courseId, title, sortOrder: nextSortOrder, createdAt: now, updatedAt: now });
}

export interface UpdateSectionOptions {
  db: Db;
  id: string;
  expectedVersion: number;
  /** Leave out to only move the version on (a reorder of the section's lessons claims the section). */
  title?: string;
  now: number;
}

export function updateSectionStatement(options: UpdateSectionOptions) {
  const { db, id, expectedVersion, title, now } = options;
  return db
    .update(sections)
    .set({ ...(title === undefined ? {} : { title }), version: expectedVersion + 1, updatedAt: now })
    .where(and(eq(sections.id, id), eq(sections.version, expectedVersion), isNull(sections.removedAt)));
}

export interface SetSectionOrderOptions {
  db: Db;
  id: string;
  courseId: string;
  sortOrder: number;
}

export function setSectionOrderStatement(options: SetSectionOrderOptions) {
  const { db, id, courseId, sortOrder } = options;
  return db
    .update(sections)
    .set({ sortOrder })
    .where(and(eq(sections.id, id), eq(sections.courseId, courseId), isNull(sections.removedAt)));
}

export interface TouchSectionOptions {
  db: Db;
  id: string;
  courseId: string;
  now: number;
}

/**
 * Marks the section changed. Guarded for one row, it proves inside the batch that the section is live and in
 * this course (used when a lesson is added to it or moved into it).
 */
export function touchLiveSectionStatement(options: TouchSectionOptions) {
  const { db, id, courseId, now } = options;
  return db
    .update(sections)
    .set({ updatedAt: now })
    .where(and(eq(sections.id, id), eq(sections.courseId, courseId), isNull(sections.removedAt)));
}

export interface SectionVersionOptions {
  db: Db;
  id: string;
  expectedVersion: number;
}

/**
 * A live section at this version, whose exam questions the course can lose: removing them must not leave a
 * published course with too small a pool.
 */
function removableWhere(options: SectionVersionOptions) {
  const { id, expectedVersion } = options;
  return and(
    eq(sections.id, id),
    eq(sections.version, expectedVersion),
    isNull(sections.removedAt),
    examPoolStaysValidSql({ courseId: sections.courseId, excludeSectionId: sections.id }),
  );
}

/** Hard delete; its lessons and questions go with it (cascade). Learner rows on those lessons (later) restrict it. */
export function deleteSectionStatement(options: SectionVersionOptions) {
  return options.db.delete(sections).where(removableWhere(options));
}

export function softRemoveSectionStatement(options: SectionVersionOptions & { now: number }) {
  const { db, expectedVersion, now } = options;
  return db
    .update(sections)
    .set({ removedAt: now, version: expectedVersion + 1, updatedAt: now })
    .where(removableWhere(options));
}

/**
 * Hard delete of every section of a course, removed ones too (a draft replaced from a course file, M22). Exam tries that
 * scored a section restrict it.
 */
export function deleteSectionsOfCourseStatement(options: { db: Db; courseId: string }) {
  const { db, courseId } = options;
  return db.delete(sections).where(eq(sections.courseId, courseId));
}
