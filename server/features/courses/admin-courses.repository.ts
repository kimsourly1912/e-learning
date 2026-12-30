import { and, count, desc, eq, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { AdminCourseState } from "#shared/contracts/admin";
import { isActiveAuthorSql } from "#server/auth/account-rows";
import { courses } from "#server/db/schema/courses";
import type { Db } from "#server/utils/db";

// The admin's reads and writes of courses they don't own (M28, decision 0068). Never a draft: being admin shows nobody's
// draft (spec "Roles"), and nobody but its author can open one, so there is nothing to take down. Never a course's content.

const leftDraft = ne(courses.status, "draft");

/**
 * The one place that works out AdminCourseState: the rows, the filter and its total all use it. `published` is exactly the
 * catalog's rule (`publishedCourse`). A draft never reaches it (`leftDraft`).
 */
const adminCourseStateSql = sql<AdminCourseState>`case
  when ${courses.takenDownAt} is not null then 'takenDown'
  when ${courses.status} <> 'published' then 'unpublished'
  when ${isActiveAuthorSql(courses.ownerId)} then 'published'
  else 'hidden' end`;

const adminCourseColumns = {
  id: courses.id,
  title: courses.title,
  ownerId: courses.ownerId,
  state: adminCourseStateSql,
  takenDownAt: courses.takenDownAt,
  takedownReason: courses.takedownReason,
  version: courses.version,
};

export interface AdminCourseQuery {
  db: Db;
  /** Part of the title, or "" for all. */
  search: string;
  state?: AdminCourseState;
  ownerId?: string;
  courseId?: string;
}

function matches(options: AdminCourseQuery): SQL | undefined {
  const { search, state, ownerId, courseId } = options;
  return and(
    leftDraft,
    search === "" ? undefined : sql`instr(lower(${courses.title}), lower(${search})) > 0`,
    state === undefined ? undefined : sql`${adminCourseStateSql} = ${state}`,
    ownerId === undefined ? undefined : eq(courses.ownerId, ownerId),
    courseId === undefined ? undefined : eq(courses.id, courseId),
  );
}

/** Newest first: ids are UUID v7. */
export function listAdminCourseRows(options: AdminCourseQuery & { limit: number; offset: number }) {
  const { db, limit, offset } = options;
  return db.select(adminCourseColumns).from(courses).where(matches(options)).orderBy(desc(courses.id)).limit(limit).offset(offset).all();
}

/** How many courses match in each state. A state with none has no row. */
export function countAdminCourseRowsByState(options: Omit<AdminCourseQuery, "state">) {
  const { db } = options;
  // "group by 1": by the first column, the state.
  return db.select({ state: adminCourseStateSql, courses: count() }).from(courses).where(matches(options)).groupBy(sql`1`).all();
}

export function findAdminCourseRow(options: { db: Db; id: string }) {
  const { db, id } = options;
  return db.select(adminCourseColumns).from(courses).where(and(eq(courses.id, id), leftDraft)).get();
}

/** The same for many courses. The ids travel as one JSON parameter: D1 allows 100 bound parameters per statement. */
export function listAdminCourseRowsByIds(options: { db: Db; ids: string[] }) {
  const { db, ids } = options;
  return db.select(adminCourseColumns).from(courses).where(and(inArray(courses.id, sql`(select value from json_each(${JSON.stringify(ids)}))`), leftDraft)).all();
}

/** How many courses the site has in each status, and how many are taken down. Counts only, drafts included. */
export function countCourseRowsByStatus(db: Db) {
  return db.select({ status: courses.status, courses: count(), takenDown: count(courses.takenDownAt) }).from(courses).groupBy(courses.status).all();
}

export type AdminCourseRow = NonNullable<Awaited<ReturnType<typeof findAdminCourseRow>>>;

/** How many courses each of these users owns, drafts included: a count only. The ids travel as one JSON parameter. */
export function countCourseRowsByOwner(options: { db: Db; ownerIds: string[] }) {
  const { db, ownerIds } = options;
  return db
    .select({ ownerId: courses.ownerId, courses: count() })
    .from(courses)
    .where(inArray(courses.ownerId, sql`(select value from json_each(${JSON.stringify(ownerIds)}))`))
    .groupBy(courses.ownerId)
    .all();
}

interface ChangeTakedownOptions {
  db: Db;
  id: string;
  expectedVersion: number;
  now: number;
}

/** Takes the course down. Zero rows (the caller guards) for a draft, a stale version or one that is down already. */
export function takeDownCourseStatement(options: ChangeTakedownOptions & { reason: string; takenDownBy: string }) {
  const { db, id, expectedVersion, reason, takenDownBy, now } = options;
  return db
    .update(courses)
    .set({ takenDownAt: now, takedownReason: reason, takenDownBy, version: expectedVersion + 1, updatedAt: now })
    .where(and(eq(courses.id, id), eq(courses.version, expectedVersion), leftDraft, isNull(courses.takenDownAt)));
}

/** Clears the takedown: the course is again what its status says. */
export function restoreCourseStatement(options: ChangeTakedownOptions) {
  const { db, id, expectedVersion, now } = options;
  return db
    .update(courses)
    .set({ takenDownAt: null, takedownReason: null, takenDownBy: null, version: expectedVersion + 1, updatedAt: now })
    .where(and(eq(courses.id, id), eq(courses.version, expectedVersion), isNotNull(courses.takenDownAt)));
}
