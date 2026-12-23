import { and, asc, count, countDistinct, desc, eq, inArray, isNotNull, lte, max, min, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";
import type { CourseReportReason } from "#shared/course-reports";
import { courseReports } from "#server/db/schema/reports";
import type { REPORT_STATUSES } from "#server/db/schema/reports";
import type { Db } from "#server/utils/db";

// Reads run; writes return statements for the service's one batch. No read returns who reported.

export type ReportStatus = (typeof REPORT_STATUSES)[number];

interface OfCourseOptions {
  db: Db;
  courseId: string;
}

function openReportsOf(courseId: string) {
  return and(eq(courseReports.courseId, courseId), eq(courseReports.status, "open"));
}

export interface InsertCourseReportOptions extends OfCourseOptions {
  id: string;
  reporterUserId: string;
  reason: CourseReportReason;
  note: string | null;
  now: number;
}

/** A second open report of the course by the same learner fails on course_reports_one_open. */
export function insertCourseReportStatement(options: InsertCourseReportOptions) {
  const { db, id, courseId, reporterUserId, reason, note, now } = options;
  return db.insert(courseReports).values({ id, courseId, reporterUserId, reason, note, createdAt: now });
}

/** Changes nothing, but counts the course's open reports: a guard of one row holds only right after the first one. */
export function touchOpenCourseReportsStatement(options: OfCourseOptions) {
  const { db, courseId } = options;
  return db.update(courseReports).set({ status: sql`${courseReports.status}` }).where(openReportsOf(courseId));
}

export function countOpenReportsOfCourse(options: OfCourseOptions) {
  const { db, courseId } = options;
  return db.$count(courseReports, openReportsOf(courseId));
}

export function countOpenCourseReports(db: Db) {
  return db.$count(courseReports, eq(courseReports.status, "open"));
}

export interface CloseCourseReportsOptions extends OfCourseOptions {
  status: "dismissed" | "actioned";
  /** The admin, from the session. */
  resolvedBy: string;
  now: number;
}

/** Closes every open report of the course. */
export function closeCourseReportsStatement(options: CloseCourseReportsOptions) {
  const { db, courseId, status, resolvedBy, now } = options;
  return db.update(courseReports).set({ status, resolvedAt: now, resolvedBy }).where(openReportsOf(courseId));
}

export interface ListCourseReportGroupsOptions {
  db: Db;
  status: ReportStatus;
  limit: number;
  offset: number;
}

/** One row per course: open ones by their oldest report, closed ones by the last decision, newest first. */
export function listCourseReportGroups(options: ListCourseReportGroupsOptions) {
  const { db, status, limit, offset } = options;
  const firstReportedAt = min(courseReports.createdAt);
  const lastResolvedAt = max(courseReports.resolvedAt);
  return db
    .select({ courseId: courseReports.courseId, reportCount: count(), firstReportedAt, lastReportedAt: max(courseReports.createdAt), lastResolvedAt })
    .from(courseReports)
    .where(eq(courseReports.status, status))
    .groupBy(courseReports.courseId)
    .orderBy(status === "open" ? asc(firstReportedAt) : desc(lastResolvedAt), asc(courseReports.courseId))
    .limit(limit)
    .offset(offset)
    .all();
}

export async function countReportedCourses(options: { db: Db; status: ReportStatus }) {
  const { db, status } = options;
  const row = await db.select({ courses: countDistinct(courseReports.courseId) }).from(courseReports).where(eq(courseReports.status, status)).get();
  return Number(row?.courses ?? 0);
}

interface OfCoursesOptions {
  db: Db;
  courseIds: string[];
  status: ReportStatus;
}

/** One JSON parameter for the ids: D1 allows 100 bound parameters per statement. */
function ofCourses(options: OfCoursesOptions): SQL | undefined {
  const { courseIds, status } = options;
  return and(inArray(courseReports.courseId, sql`(select value from json_each(${JSON.stringify(courseIds)}))`), eq(courseReports.status, status));
}

export function countReasonsOfCourses(options: OfCoursesOptions) {
  const { db } = options;
  const reports = count();
  return db
    .select({ courseId: courseReports.courseId, reason: courseReports.reason, count: reports })
    .from(courseReports)
    .where(ofCourses(options))
    .groupBy(courseReports.courseId, courseReports.reason)
    .orderBy(desc(reports), asc(courseReports.reason))
    .all();
}

/** The newest notes of each course, at most `perCourse` of them. */
export function listNotesOfCourses(options: OfCoursesOptions & { perCourse: number }) {
  const { db, perCourse } = options;
  const ranked = db
    .select({
      courseId: courseReports.courseId,
      reason: courseReports.reason,
      note: courseReports.note,
      createdAt: courseReports.createdAt,
      place: sql<number>`row_number() over (partition by ${courseReports.courseId} order by ${courseReports.createdAt} desc, ${courseReports.id} desc)`.as("place"),
    })
    .from(courseReports)
    .where(and(ofCourses(options), isNotNull(courseReports.note)))
    .as("ranked");
  return db
    .select({ courseId: ranked.courseId, reason: ranked.reason, note: ranked.note, createdAt: ranked.createdAt })
    .from(ranked)
    .where(lte(ranked.place, perCourse))
    .orderBy(asc(ranked.courseId), asc(ranked.place))
    .all();
}
