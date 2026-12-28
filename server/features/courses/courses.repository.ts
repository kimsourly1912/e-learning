import { and, desc, eq, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { courses } from "#server/db/schema/courses";
import { hiddenSlugFromTitle } from "#shared/courses";
import type { Db } from "#server/utils/db";
import { learnerCourseStatusSql } from "./player.repository";
import { coursePublishableSql, examPoolBigEnoughSql } from "./questions.repository";

// Reads run; writes return statements for runBatch. Author-only data, drafts included, so every read here takes the
// owner (M27, decision 0067): a course of another author is not found, the same as one that doesn't exist.

export type CourseRow = typeof courses.$inferSelect;

export function listCourseRows(options: { db: Db; ownerId: string }) {
  const { db, ownerId } = options;
  return db.select().from(courses).where(eq(courses.ownerId, ownerId)).orderBy(desc(courses.updatedAt)).all();
}

/**
 * One page of an owner's courses, newest first: ids are UUID v7, so their order is the order they were made in. `after` is
 * only a position, so another author's course id there gives nothing away. Only what the API's list shows (decision 0073).
 * An archived course is listed and marked, so a script doesn't take it for a missing one (decision 0086).
 */
export function listCoursePageRows(options: { db: Db; ownerId: string; after?: string; limit: number }) {
  const { db, ownerId, after, limit } = options;
  return db
    .select({ id: courses.id, title: courses.title, status: courses.status, version: courses.version, fileVersion: courses.fileVersion, archivedAt: courses.archivedAt, createdAt: courses.createdAt })
    .from(courses)
    .where(and(eq(courses.ownerId, ownerId), after === undefined ? undefined : lt(courses.id, after)))
    .orderBy(desc(courses.id))
    .limit(limit)
    .all();
}

export function findCourse(options: { db: Db; id: string; ownerId: string }) {
  const { db, id, ownerId } = options;
  return db.select().from(courses).where(and(eq(courses.id, id), eq(courses.ownerId, ownerId))).get();
}

/** Which of these courses the user owns. */
export async function listOwnedCourseIdRows(options: { db: Db; ownerId: string; ids: string[] }) {
  const { db, ownerId, ids } = options;
  if (ids.length === 0) return [];
  return db.select({ id: courses.id }).from(courses).where(and(eq(courses.ownerId, ownerId), inArray(courses.id, ids))).all();
}

/**
 * The course a stored file belongs to, whoever owns it (the /files route, M27). Who may read the file is the route's
 * decision (fileAccess); this only says whose course it is and its status for learners.
 */
export function findCourseOfFile(options: { db: Db; id: string }) {
  const { db, id } = options;
  return db.select({ id: courses.id, ownerId: courses.ownerId, status: learnerCourseStatusSql, coverKey: courses.coverKey }).from(courses).where(eq(courses.id, id)).get();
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
  /** The author making it: the session's user, or the API key's. Never from input. */
  ownerId: string;
  title: string;
  /** Optional details a course file brings (M19); left out, the column defaults apply. */
  summary?: string;
  description?: string;
  categoryId?: string | null;
  coverKey?: string | null;
  examQuestionsPerTry?: number;
  /** The exam switch (M21). Left out, the course starts with the exam off. */
  examEnabled?: boolean;
  now: number;
}

/**
 * A new draft. Status stays 'draft' and access_type 'free' (their defaults): v1 never sets 'paid', and no caller can
 * pass a status. The hidden slug comes from the title (decision 0054).
 */
export function insertCourseStatement(options: InsertCourseOptions) {
  const { db, id, ownerId, title, summary, description, categoryId, coverKey, examQuestionsPerTry, examEnabled, now } = options;
  const slug = hiddenSlugFromTitle({ title, fallback: "course" });
  return db
    .insert(courses)
    .values({ id, ownerId, title, slug, summary, description, categoryId, coverKey, examQuestionsPerTry, examEnabled, createdAt: now, updatedAt: now });
}

export interface ReplaceDraftCourseOptions {
  db: Db;
  id: string;
  expectedVersion: number;
  title: string;
  /** Left out by the course file: back to the column default (""). */
  summary?: string;
  description?: string;
  categoryId: string | null;
  coverKey: string | null;
  examQuestionsPerTry: number;
  examEnabled: boolean;
  now: number;
}

/**
 * A draft replaced from a course file (M22): every field the file sets, written over the old ones, only while the course
 * is still a draft at this version (the batch guard checks 1 row). The id, status, access type and created_at stay.
 */
export function replaceDraftCourseStatement(options: ReplaceDraftCourseOptions) {
  const { db, id, expectedVersion, title, summary, description, categoryId, coverKey, examQuestionsPerTry, examEnabled, now } = options;
  return db
    .update(courses)
    .set({
      title,
      slug: hiddenSlugFromTitle({ title, fallback: "course" }),
      summary: summary ?? "",
      description: description ?? "",
      categoryId,
      coverKey,
      examQuestionsPerTry,
      examEnabled,
      version: expectedVersion + 1,
      updatedAt: now,
    })
    .where(and(eq(courses.id, id), eq(courses.version, expectedVersion), eq(courses.status, "draft")));
}

/**
 * Remembers the draft's version as the one its course file was saved at (decision 0072). The last content step of an
 * import's or replace's batch: the content rows before it have moved the version (triggers).
 */
export function markDraftFileVersionStatement(options: { db: Db; id: string }) {
  const { db, id } = options;
  return db.update(courses).set({ fileVersion: sql`${courses.version}` }).where(eq(courses.id, id));
}

export interface CourseChanges {
  /** A new title also rewrites the hidden slug, in the same statement. */
  title?: string;
  summary?: string;
  description?: string;
  categoryId?: string | null;
  coverKey?: string | null;
  examQuestionsPerTry?: number;
  examEnabled?: boolean;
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
 * try, or turning the exam on (M21), is saved only if the course is a draft, its exam stays off, or its exam pool is
 * big enough for it. Turning the exam off needs no pool.
 */
export function updateCourseStatement(options: UpdateCourseOptions) {
  const { db, id, expectedVersion, changes, now } = options;
  return db
    .update(courses)
    .set({ ...changes, ...slugOf(changes), version: expectedVersion + 1, updatedAt: now })
    .where(and(eq(courses.id, id), eq(courses.version, expectedVersion), examPoolGuardSql(changes)));
}

function slugOf(changes: CourseChanges) {
  return changes.title === undefined ? {} : { slug: hiddenSlugFromTitle({ title: changes.title, fallback: "course" }) };
}

/**
 * The pool guard of an update, or undefined when the update can't make the exam need a bigger pool. Since M23 a course
 * that has left draft is edited only through its update, so the non-draft branches no longer run on live rows: they stay
 * as the last guard behind the service checks.
 */
function examPoolGuardSql(changes: CourseChanges) {
  const { examQuestionsPerTry, examEnabled } = changes;
  if (examEnabled === false) return undefined;
  if (examEnabled === undefined && examQuestionsPerTry === undefined) return undefined;
  const bigEnough = examPoolBigEnoughSql({ questionsPerTry: examQuestionsPerTry ?? courses.examQuestionsPerTry });
  // Turning it on checks the pool whatever the old value; otherwise only while the exam stays on.
  return examEnabled === true
    ? sql`(${courses.status} = 'draft' or ${bigEnough})`
    : sql`(${courses.status} = 'draft' or ${courses.examEnabled} = 0 or ${bigEnough})`;
}

/**
 * draft or unpublished -> published, only if the version matches, the course isn't taken down (M28) and every publish rule
 * still holds inside the SQL (coursePublishableSql). published_at keeps the first publish time.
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
        isNull(courses.takenDownAt),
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

export interface OwnCourseOptions {
  db: Db;
  id: string;
  ownerId: string;
  expectedVersion: number;
}

/**
 * Archive and restore move the version on but change no content, so they mustn't look like a person's edit
 * (`editedOnSite`, decision 0073): a file_version equal to the version moves with it.
 */
const fileVersionFollows = sql`case when ${courses.fileVersion} = ${courses.version} then ${courses.version} + 1 else ${courses.fileVersion} end`;

/**
 * Archives the owner's course, unpublishing a published one in the same statement (decision 0086), so there is no moment
 * where it is both (a trigger refuses that too). Zero rows for a stale version or a course archived already.
 */
export function archiveCourseStatement(options: OwnCourseOptions & { now: number }) {
  const { db, id, ownerId, expectedVersion, now } = options;
  return db
    .update(courses)
    .set({
      archivedAt: now,
      status: sql`case when ${courses.status} = 'published' then 'unpublished' else ${courses.status} end`,
      version: expectedVersion + 1,
      fileVersion: fileVersionFollows,
      updatedAt: now,
    })
    .where(and(eq(courses.id, id), eq(courses.ownerId, ownerId), eq(courses.version, expectedVersion), isNull(courses.archivedAt)));
}

/** Brings an archived course back as the draft or unpublished course it is; never published. */
export function restoreArchivedCourseStatement(options: OwnCourseOptions & { now: number }) {
  const { db, id, ownerId, expectedVersion, now } = options;
  return db
    .update(courses)
    .set({ archivedAt: null, version: expectedVersion + 1, fileVersion: fileVersionFollows, updatedAt: now })
    .where(and(eq(courses.id, id), eq(courses.ownerId, ownerId), eq(courses.version, expectedVersion), isNotNull(courses.archivedAt)));
}

/**
 * Deletes the owner's draft or archived course, unless the admin took it down. Its content, open update and reports go
 * with it (cascade). Any learner row (progress, exam try, certificate) makes it fail: the restrict keys are the guard.
 */
export function deleteCourseStatement(options: OwnCourseOptions) {
  const { db, id, ownerId, expectedVersion } = options;
  return db
    .delete(courses)
    .where(and(
      eq(courses.id, id),
      eq(courses.ownerId, ownerId),
      eq(courses.version, expectedVersion),
      isNull(courses.takenDownAt),
      or(eq(courses.status, "draft"), isNotNull(courses.archivedAt)),
    ));
}
