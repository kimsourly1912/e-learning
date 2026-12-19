import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { courses } from "#server/db/schema/courses";
import { hiddenSlugFromTitle } from "#shared/courses";
import type { Db } from "#server/utils/db";
import { coursePublishableSql, examPoolBigEnoughSql } from "./questions.repository";

// Reads run; writes return statements for runBatch. Author-only data: every course, drafts included.

export type CourseRow = typeof courses.$inferSelect;

export function listCourseRows(db: Db) {
  return db.select().from(courses).orderBy(desc(courses.updatedAt)).all();
}

export function findCourse(options: { db: Db; id: string }) {
  const { db, id } = options;
  return db.select().from(courses).where(eq(courses.id, id)).get();
}

/** The cover keys of these courses (the daily job's unsaved upload check). */
export async function listCourseCoversByIds(options: { db: Db; ids: string[] }) {
  const { db, ids } = options;
  if (ids.length === 0) return [];
  return db.select({ id: courses.id, coverKey: courses.coverKey }).from(courses).where(inArray(courses.id, ids)).all();
}

export interface InsertCourseOptions {
  db: Db;
  id: string;
  title: string;
  /** Optional details a course file brings (M19); left out, the column defaults apply. */
  summary?: string;
  description?: string;
  categoryId?: string | null;
  coverKey?: string | null;
  examQuestionsPerTry?: number;
  now: number;
}

/**
 * A new draft. Status stays 'draft' and access_type 'free' (their defaults): v1 never sets 'paid', and no caller can
 * pass a status. The hidden slug comes from the title (decision 0054).
 */
export function insertCourseStatement(options: InsertCourseOptions) {
  const { db, id, title, summary, description, categoryId, coverKey, examQuestionsPerTry, now } = options;
  const slug = hiddenSlugFromTitle({ title, fallback: "course" });
  return db.insert(courses).values({ id, title, slug, summary, description, categoryId, coverKey, examQuestionsPerTry, createdAt: now, updatedAt: now });
}

export interface CourseChanges {
  /** A new title also rewrites the hidden slug, in the same statement. */
  title?: string;
  summary?: string;
  description?: string;
  categoryId?: string | null;
  coverKey?: string | null;
  examQuestionsPerTry?: number;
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
 * version, which is how a reorder of the course's sections claims the course. A new number of exam questions per
 * try is saved only if the course is a draft or its exam pool is big enough for it.
 */
export function updateCourseStatement(options: UpdateCourseOptions) {
  const { db, id, expectedVersion, changes, now } = options;
  const { examQuestionsPerTry } = changes;
  const poolGuard = examQuestionsPerTry === undefined
    ? undefined
    : sql`(${courses.status} = 'draft' or ${examPoolBigEnoughSql({ questionsPerTry: examQuestionsPerTry })})`;
  const slug = changes.title === undefined ? {} : { slug: hiddenSlugFromTitle({ title: changes.title, fallback: "course" }) };
  return db
    .update(courses)
    .set({ ...changes, ...slug, version: expectedVersion + 1, updatedAt: now })
    .where(and(eq(courses.id, id), eq(courses.version, expectedVersion), poolGuard));
}

/**
 * draft or unpublished -> published, only if the version matches and every publish rule still holds inside the SQL
 * (coursePublishableSql). published_at keeps the first publish time.
 */
export function publishCourseStatement(options: { db: Db; id: string; expectedVersion: number; now: number }) {
  const { db, id, expectedVersion, now } = options;
  return db
    .update(courses)
    .set({ status: "published", publishedAt: sql`coalesce(${courses.publishedAt}, ${now})`, version: expectedVersion + 1, updatedAt: now })
    .where(
      and(
        eq(courses.id, id),
        eq(courses.version, expectedVersion),
        inArray(courses.status, ["draft", "unpublished"]),
        coursePublishableSql({ questionsPerTry: courses.examQuestionsPerTry }),
      ),
    );
}

/** published -> unpublished, only if the version matches. */
export function unpublishCourseStatement(options: { db: Db; id: string; expectedVersion: number; now: number }) {
  const { db, id, expectedVersion, now } = options;
  return db
    .update(courses)
    .set({ status: "unpublished", version: expectedVersion + 1, updatedAt: now })
    .where(and(eq(courses.id, id), eq(courses.version, expectedVersion), eq(courses.status, "published")));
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
