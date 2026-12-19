import { and, asc, eq, sql } from "drizzle-orm";
import type { Db } from "#server/utils/db";
import { LIVE_CONTENT, sectionIsLive, sectionRemovedAt } from "./content-target";
import type { ContentTarget } from "./content-target";
import { examPoolStaysValidSql } from "./questions.repository";

// Reads run; writes return statements for runBatch. Every function takes the content target (live or a course's
// update, decision 0059). Writes to a live section only touch live ones (removed_at null); update rows are never
// removed, so a remove inside an update deletes the row.

export interface SectionRow {
  id: string;
  courseId: string;
  title: string;
  sortOrder: number;
  /** Always null for an update row. */
  removedAt: number | null;
  version: number;
  createdAt: number;
  updatedAt: number;
}

function sectionFields(target: ContentTarget) {
  const table = target.sections;
  return {
    id: table.id,
    courseId: table.courseId,
    title: table.title,
    sortOrder: table.sortOrder,
    removedAt: sectionRemovedAt(target),
    version: table.version,
    createdAt: table.createdAt,
    updatedAt: table.updatedAt,
  };
}

/** The course's live sections in order. */
export function listLiveSections(options: { db: Db; target: ContentTarget; courseId: string }): Promise<SectionRow[]> {
  const { db, target, courseId } = options;
  const table = target.sections;
  return db
    .select(sectionFields(target))
    .from(table)
    .where(and(eq(table.courseId, courseId), sectionIsLive(target)))
    .orderBy(asc(table.sortOrder), asc(table.id))
    .all();
}

export function findSection(options: { db: Db; target: ContentTarget; id: string }): Promise<SectionRow | undefined> {
  const { db, target, id } = options;
  return db.select(sectionFields(target)).from(target.sections).where(eq(target.sections.id, id)).get();
}

export interface InsertSectionOptions {
  db: Db;
  target: ContentTarget;
  id: string;
  courseId: string;
  title: string;
  now: number;
}

/** Adds the section at the end of the course (the foreign key refuses a missing course, or a course with no update). */
export function insertSectionStatement(options: InsertSectionOptions) {
  const { db, target, id, courseId, title, now } = options;
  const table = target.sections;
  const nextSortOrder = sql<number>`(select coalesce(max(${table.sortOrder}) + 1, 0) from ${table} where ${table.courseId} = ${courseId})`;
  return db.insert(table).values({ id, courseId, title, sortOrder: nextSortOrder, createdAt: now, updatedAt: now });
}

export interface UpdateSectionOptions {
  db: Db;
  target: ContentTarget;
  id: string;
  expectedVersion: number;
  /** Leave out to only move the version on (a reorder of the section's lessons claims the section). */
  title?: string;
  now: number;
}

export function updateSectionStatement(options: UpdateSectionOptions) {
  const { db, target, id, expectedVersion, title, now } = options;
  const table = target.sections;
  return db
    .update(table)
    .set({ ...(title === undefined ? {} : { title }), version: expectedVersion + 1, updatedAt: now })
    .where(and(eq(table.id, id), eq(table.version, expectedVersion), sectionIsLive(target)));
}

export interface SetSectionOrderOptions {
  db: Db;
  target: ContentTarget;
  id: string;
  courseId: string;
  sortOrder: number;
}

export function setSectionOrderStatement(options: SetSectionOrderOptions) {
  const { db, target, id, courseId, sortOrder } = options;
  const table = target.sections;
  return db
    .update(table)
    .set({ sortOrder })
    .where(and(eq(table.id, id), eq(table.courseId, courseId), sectionIsLive(target)));
}

export interface TouchSectionOptions {
  db: Db;
  target: ContentTarget;
  id: string;
  courseId: string;
  now: number;
}

/**
 * Marks the section changed. Guarded for one row, it proves inside the batch that the section is live and in
 * this course (used when a lesson is added to it or moved into it).
 */
export function touchLiveSectionStatement(options: TouchSectionOptions) {
  const { db, target, id, courseId, now } = options;
  const table = target.sections;
  return db
    .update(table)
    .set({ updatedAt: now })
    .where(and(eq(table.id, id), eq(table.courseId, courseId), sectionIsLive(target)));
}

export interface SectionVersionOptions {
  db: Db;
  target: ContentTarget;
  id: string;
  expectedVersion: number;
}

/**
 * A section at this version. A live one must be live, and its exam questions must be ones the course can lose:
 * removing them must not leave a published course with too small a pool. Inside an update the pool is free (publish
 * checks it).
 */
function removableWhere(options: SectionVersionOptions) {
  const { target, id, expectedVersion } = options;
  if (target.kind === "update") return and(eq(target.sections.id, id), eq(target.sections.version, expectedVersion));
  const table = target.sections;
  return and(
    eq(table.id, id),
    eq(table.version, expectedVersion),
    sectionIsLive(target),
    examPoolStaysValidSql({ courseId: table.courseId, excludeSectionId: table.id }),
  );
}

/** Hard delete; its lessons and questions go with it (cascade). Learner rows on live lessons restrict it. */
export function deleteSectionStatement(options: SectionVersionOptions) {
  return options.db.delete(options.target.sections).where(removableWhere(options));
}

/** Live sections only: an update row is deleted instead. */
export function softRemoveSectionStatement(options: Omit<SectionVersionOptions, "target"> & { now: number }) {
  const { db, expectedVersion, now } = options;
  return db
    .update(LIVE_CONTENT.sections)
    .set({ removedAt: now, version: expectedVersion + 1, updatedAt: now })
    .where(removableWhere({ ...options, target: LIVE_CONTENT }));
}

/**
 * Hard delete of every section of a course, removed ones too (a draft replaced from a course file, M22; an update
 * replaced from one, M23). Exam tries that scored a live section restrict it.
 */
export function deleteSectionsOfCourseStatement(options: { db: Db; target: ContentTarget; courseId: string }) {
  const { db, target, courseId } = options;
  return db.delete(target.sections).where(eq(target.sections.courseId, courseId));
}
