import { and, count, countDistinct, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { AnyColumn } from "drizzle-orm";
import { courseProgress, lessonProgress } from "#server/db/schema/progress";
import type { Db } from "#server/utils/db";

// Reads run; writes return statements for the service's one batch. Every query is scoped by the session's user id,
// which the service takes from the actor, never from the client.

export function findCourseProgress(options: { db: Db; userId: string; courseId: string }) {
  const { db, userId, courseId } = options;
  return db
    .select()
    .from(courseProgress)
    .where(and(eq(courseProgress.userId, userId), eq(courseProgress.courseId, courseId)))
    .get();
}

/** The learner's started courses, most recent activity first (My learning). */
export function listMyCourseProgress(options: { db: Db; userId: string }) {
  const { db, userId } = options;
  return db
    .select()
    .from(courseProgress)
    .where(eq(courseProgress.userId, userId))
    .orderBy(desc(courseProgress.lastActivityAt), desc(courseProgress.courseId))
    .all();
}

export type CourseProgressRow = Awaited<ReturnType<typeof listMyCourseProgress>>[number];

/** Lessons the learner completed, in one course or in all of them. */
export function listCompletedLessons(options: { db: Db; userId: string; courseId?: string }) {
  const { db, userId, courseId } = options;
  return db
    .select({ courseId: lessonProgress.courseId, lessonId: lessonProgress.lessonId })
    .from(lessonProgress)
    .where(
      and(
        eq(lessonProgress.userId, userId),
        courseId === undefined ? undefined : eq(lessonProgress.courseId, courseId),
        isNotNull(lessonProgress.completedAt),
      ),
    )
    .all();
}

/**
 * The learner's paid kinds of finished lessons, for the verify replay: done by watching, reading or passing the quiz.
 * Carried-over videos pay nothing (agreed, M8), so they are left out here.
 */
export function listFinishedLessonsToPay(options: { db: Db; userId: string }) {
  const { db, userId } = options;
  return db
    .select({ lessonId: lessonProgress.lessonId, completedVia: lessonProgress.completedVia, completedAt: lessonProgress.completedAt })
    .from(lessonProgress)
    .where(
      and(
        eq(lessonProgress.userId, userId),
        isNotNull(lessonProgress.completedAt),
        inArray(lessonProgress.completedVia, ["video", "document", "quiz"]),
      ),
    )
    .all();
}

export function findLessonProgress(options: { db: Db; userId: string; lessonId: string }) {
  const { db, userId, lessonId } = options;
  return db
    .select()
    .from(lessonProgress)
    .where(and(eq(lessonProgress.userId, userId), eq(lessonProgress.lessonId, lessonId)))
    .get();
}

export type LessonProgressRow = NonNullable<Awaited<ReturnType<typeof findLessonProgress>>>;

export interface CourseActivityOptions {
  db: Db;
  userId: string;
  courseId: string;
  /** The lesson opened or worked on, for "continue where you left off". */
  lessonId: string;
  now: number;
}

/**
 * Starts the course if needed (no enroll step: opening a lesson starts it) and records the lesson and the time
 * for "continue" and My learning's order. The time only moves forward, so a late request never reorders the list.
 */
export function courseActivityStatement(options: CourseActivityOptions) {
  const { db, userId, courseId, lessonId, now } = options;
  return db
    .insert(courseProgress)
    .values({ userId, courseId, startedAt: now, lastLessonId: lessonId, lastActivityAt: now })
    .onConflictDoUpdate({
      target: [courseProgress.userId, courseProgress.courseId],
      set: {
        lastLessonId: sql`excluded.last_lesson_id`,
        lastActivityAt: sql`max(${courseProgress.lastActivityAt}, excluded.last_activity_at)`,
      },
    });
}

/**
 * For work in a lesson (a heartbeat, "Mark as complete", a sent quiz): starts the course with this lesson if needed,
 * else only moves the time forward. "Continue" stays where the learner opened last, so a late answer never takes it
 * back to the lesson they left.
 */
export function courseWorkStatement(options: CourseActivityOptions) {
  const { db, userId, courseId, lessonId, now } = options;
  return db
    .insert(courseProgress)
    .values({ userId, courseId, startedAt: now, lastLessonId: lessonId, lastActivityAt: now })
    .onConflictDoUpdate({
      target: [courseProgress.userId, courseProgress.courseId],
      set: { lastActivityAt: sql`max(${courseProgress.lastActivityAt}, excluded.last_activity_at)` },
    });
}

/** Starts the course if needed and changes nothing else (carryover). */
export function ensureCourseStartedStatement(options: { db: Db; userId: string; courseId: string; now: number }) {
  const { db, userId, courseId, now } = options;
  return db
    .insert(courseProgress)
    .values({ userId, courseId, startedAt: now, lastActivityAt: now })
    .onConflictDoNothing({ target: [courseProgress.userId, courseProgress.courseId] });
}

export interface FirstBeatOptions {
  db: Db;
  userId: string;
  courseId: string;
  lessonId: string;
  positionSeconds: number;
  /** The beat completes the lesson (only possible for a very short video). */
  complete: boolean;
  now: number;
}

/** The lesson's first heartbeat. Changes no row if another beat made the row first (the service guards it). */
export function insertFirstBeatStatement(options: FirstBeatOptions) {
  const { db, userId, courseId, lessonId, positionSeconds, complete, now } = options;
  return db
    .insert(lessonProgress)
    .values({
      userId,
      courseId,
      lessonId,
      videoPositionSeconds: positionSeconds,
      lastBeatAt: now,
      completedAt: complete ? now : null,
      completedVia: complete ? "video" : null,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing({ target: [lessonProgress.userId, lessonProgress.lessonId] });
}

export interface NextBeatOptions {
  db: Db;
  userId: string;
  lessonId: string;
  /** last_beat_at as the service read it. The update changes no row if another beat came in since. */
  expectedLastBeatAt: number | null;
  positionSeconds: number;
  /** The beat completes the lesson. Then the update also needs the row to be not completed yet. */
  complete: boolean;
  now: number;
}

/**
 * A later heartbeat, as a compare-and-set on last_beat_at: if another tab's beat (or a carryover, for a completing
 * beat) changed the row since it was read, no row changes and the service's guard rolls the batch back, points
 * included. So two tabs can never be credited twice for the same real time.
 */
export function updateBeatStatement(options: NextBeatOptions) {
  const { db, userId, lessonId, expectedLastBeatAt, positionSeconds, complete, now } = options;
  return db
    .update(lessonProgress)
    .set({
      videoPositionSeconds: positionSeconds,
      lastBeatAt: now,
      updatedAt: now,
      ...(complete ? { completedAt: now, completedVia: "video" as const } : {}),
    })
    .where(
      and(
        eq(lessonProgress.userId, userId),
        eq(lessonProgress.lessonId, lessonId),
        // `is` compares null to null as equal, so the very first stored beat (null) is matched too.
        sql`${lessonProgress.lastBeatAt} is ${expectedLastBeatAt}`,
        complete ? sql`${lessonProgress.completedAt} is null` : undefined,
      ),
    );
}

export interface CompleteLessonOptions {
  db: Db;
  userId: string;
  courseId: string;
  lessonId: string;
  /** How it was done: "Mark as complete" on a document, or the first pass of a quiz. */
  via: "document" | "quiz";
  now: number;
}

/**
 * Marks a document or quiz lesson complete. Changes one row when it wasn't complete yet, and none when it already
 * was, so a lesson keeps when and how it was first done.
 */
export function completeLessonStatement(options: CompleteLessonOptions) {
  const { db, userId, courseId, lessonId, via, now } = options;
  return db
    .insert(lessonProgress)
    .values({ userId, courseId, lessonId, completedAt: now, completedVia: via, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({
      target: [lessonProgress.userId, lessonProgress.lessonId],
      set: { completedAt: sql`excluded.completed_at`, completedVia: sql`excluded.completed_via`, updatedAt: sql`excluded.updated_at` },
      setWhere: sql`${lessonProgress.completedAt} is null`,
    });
}

export interface CarryoverOptions {
  db: Db;
  userId: string;
  lessons: { courseId: string; lessonId: string }[];
  now: number;
}

/**
 * Marks videos watched as a visitor as done (completed_via 'carryover'). A lesson already done keeps how it was
 * done. One multi-row statement; the service sends at most CARRYOVER_ROWS_PER_STATEMENT rows, under D1's 100
 * bound parameters (9 per row; every column is given, so none falls back to a default).
 */
export function carryoverStatement(options: CarryoverOptions) {
  const { db, userId, lessons, now } = options;
  return db
    .insert(lessonProgress)
    .values(lessons.map(({ courseId, lessonId }) => ({
      userId,
      courseId,
      lessonId,
      videoPositionSeconds: 0,
      lastBeatAt: null,
      completedAt: now,
      completedVia: "carryover" as const,
      createdAt: now,
      updatedAt: now,
    })))
    .onConflictDoUpdate({
      target: [lessonProgress.userId, lessonProgress.lessonId],
      set: { completedAt: sql`excluded.completed_at`, completedVia: sql`excluded.completed_via`, updatedAt: sql`excluded.updated_at` },
      setWhere: sql`${lessonProgress.completedAt} is null`,
    });
}

export const CARRYOVER_ROWS_PER_STATEMENT = 10;

/**
 * Marks the course finished (the exam passed with every visible lesson done, M10). Changes no row when it was
 * finished already, so a course keeps when it was first finished.
 */
export function completeCourseStatement(options: { db: Db; userId: string; courseId: string; now: number }) {
  const { db, userId, courseId, now } = options;
  return db
    .update(courseProgress)
    .set({ completedAt: now, lastActivityAt: sql`max(${courseProgress.lastActivityAt}, ${now})` })
    .where(and(eq(courseProgress.userId, userId), eq(courseProgress.courseId, courseId), sql`${courseProgress.completedAt} is null`));
}

// Author stats (plan M13): counts over every learner, never a learner's rows. Deleted learners' rows are gone, so they
// drop out by themselves.

export interface CourseStatsOptions {
  db: Db;
  /** The author's own courses (M27). */
  courseIds: string[];
}

interface InCoursesOptions {
  column: AnyColumn;
  courseIds: string[];
}

/** One JSON parameter for any number of ids (D1 takes at most 100 bound parameters). */
function inCourses(options: InCoursesOptions) {
  const { column, courseIds } = options;
  return sql`${column} in (select value from json_each(${JSON.stringify(courseIds)}))`;
}

/** Learners who started each course (one course_progress row each). */
export function countLearnersByCourse(options: CourseStatsOptions) {
  const { db, courseIds } = options;
  return db
    .select({ courseId: courseProgress.courseId, learners: sql<number>`count(*)` })
    .from(courseProgress)
    .where(inCourses({ column: courseProgress.courseId, courseIds }))
    .groupBy(courseProgress.courseId)
    .all();
}

/** Learners who started the course and haven't completed it (M23: Review warns before lessons are added or removed). */
export async function countLearnersInProgress(options: { db: Db; courseId: string }) {
  const { db, courseId } = options;
  const row = await db
    .select({ count: sql<number>`count(*)` })
    .from(courseProgress)
    .where(and(eq(courseProgress.courseId, courseId), isNull(courseProgress.completedAt)))
    .get();
  return Number(row?.count ?? 0);
}

/** Done lesson rows per course, removed lessons and carryover included (owner's decision, M13). */
export function countCompletionsByCourse(options: CourseStatsOptions) {
  const { db, courseIds } = options;
  return db
    .select({ courseId: lessonProgress.courseId, completions: sql<number>`count(*)` })
    .from(lessonProgress)
    .where(and(isNotNull(lessonProgress.completedAt), inCourses({ column: lessonProgress.courseId, courseIds })))
    .groupBy(lessonProgress.courseId)
    .all();
}

/** Learners who started any of these courses, each counted once. */
export async function countAllLearners(options: CourseStatsOptions) {
  const { db, courseIds } = options;
  const row = await db
    .select({ learners: sql<number>`count(distinct ${courseProgress.userId})` })
    .from(courseProgress)
    .where(inCourses({ column: courseProgress.courseId, courseIds }))
    .get();
  return row?.learners ?? 0;
}

/** Accounts that started any course of the site. */
export async function countLearnersOfSite(db: Db) {
  const row = await db.select({ learners: countDistinct(courseProgress.userId) }).from(courseProgress).get();
  return Number(row?.learners ?? 0);
}

/** Courses this learner has finished (a count only). */
export async function countFinishedCoursesOfUser(options: { db: Db; userId: string }) {
  const { db, userId } = options;
  const row = await db
    .select({ count: count() })
    .from(courseProgress)
    .where(and(eq(courseProgress.userId, userId), isNotNull(courseProgress.completedAt)))
    .get();
  return Number(row?.count ?? 0);
}
