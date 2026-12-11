import { and, desc, eq } from "drizzle-orm";
import { courses } from "#server/db/schema/courses";
import type { Db } from "#server/utils/db";

// Reads run; writes return statements for runBatch. Author-only data: every course, drafts included.

export type CourseRow = typeof courses.$inferSelect;

export function listCourseRows(db: Db) {
  return db.select().from(courses).orderBy(desc(courses.updatedAt)).all();
}

export function findCourse(options: { db: Db; id: string }) {
  const { db, id } = options;
  return db.select().from(courses).where(eq(courses.id, id)).get();
}

export interface InsertCourseOptions {
  db: Db;
  id: string;
  title: string;
  slug: string;
  now: number;
}

/** A new draft. access_type stays 'free' (its default): v1 never sets 'paid'. */
export function insertCourseStatement(options: InsertCourseOptions) {
  const { db, id, title, slug, now } = options;
  return db.insert(courses).values({ id, title, slug, createdAt: now, updatedAt: now });
}

export interface CourseChanges {
  title?: string;
  slug?: string;
  summary?: string;
  description?: string;
  categoryId?: string | null;
  coverKey?: string | null;
}

export interface UpdateCourseOptions {
  db: Db;
  id: string;
  expectedVersion: number;
  changes: CourseChanges;
  now: number;
}

/**
 * Changes one row only if the version still matches, and moves the version on. With no changes it only moves the
 * version, which is how a reorder of the course's sections claims the course.
 */
export function updateCourseStatement(options: UpdateCourseOptions) {
  const { db, id, expectedVersion, changes, now } = options;
  return db
    .update(courses)
    .set({ ...changes, version: expectedVersion + 1, updatedAt: now })
    .where(and(eq(courses.id, id), eq(courses.version, expectedVersion)));
}

export interface DeleteCourseOptions {
  db: Db;
  id: string;
  expectedVersion: number;
}

/** Deletes a draft only; sections and lessons go with it (cascade). Learner rows (later) restrict it. */
export function deleteDraftCourseStatement(options: DeleteCourseOptions) {
  const { db, id, expectedVersion } = options;
  return db
    .delete(courses)
    .where(and(eq(courses.id, id), eq(courses.version, expectedVersion), eq(courses.status, "draft")));
}
