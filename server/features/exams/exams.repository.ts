import { and, asc, eq, inArray, lt, sql } from "drizzle-orm";
import type { AnyColumn, SQL } from "drizzle-orm";
import { examTries, examTryQuestions } from "#server/db/schema/exams";
import type { Db } from "#server/utils/db";

// Final exam tries (plan M10). Reads run; writes return statements for the service's one batch. Every learner query is
// scoped by the session's user id. Never the answer key: that is exam-keys.repository.ts alone
// (test/unit/answer-keys.test.ts).

const tryColumns = {
  id: examTries.id,
  userId: examTries.userId,
  courseId: examTries.courseId,
  tryNumber: examTries.tryNumber,
  status: examTries.status,
  questionCount: examTries.questionCount,
  passPercent: examTries.passPercent,
  startedAt: examTries.startedAt,
  deadlineAt: examTries.deadlineAt,
  closedAt: examTries.closedAt,
  closedBy: examTries.closedBy,
  correctCount: examTries.correctCount,
  scorePercent: examTries.scorePercent,
  sectionScoresJson: examTries.sectionScoresJson,
};

/** The learner's tries of one course, first try first. */
export function listMyTries(options: { db: Db; userId: string; courseId: string }) {
  const { db, userId, courseId } = options;
  return db
    .select(tryColumns)
    .from(examTries)
    .where(and(eq(examTries.userId, userId), eq(examTries.courseId, courseId)))
    .orderBy(asc(examTries.tryNumber))
    .all();
}

export type ExamTryRow = Awaited<ReturnType<typeof listMyTries>>[number];

/** The learner's tries in some courses, for the exam state in the signed-in summary. Only what the state needs. */
export function listMyTryStates(options: { db: Db; userId: string; courseIds: string[] }) {
  const { db, userId, courseIds } = options;
  return db
    .select({
      courseId: examTries.courseId,
      status: examTries.status,
      tryNumber: examTries.tryNumber,
      closedAt: examTries.closedAt,
      deadlineAt: examTries.deadlineAt,
    })
    .from(examTries)
    .where(and(eq(examTries.userId, userId), inArray(examTries.courseId, courseIds)))
    .all();
}

/** The learner's passed tries, one per course at most (exam_tries_one_pass). */
export function listPassedTriesOfUser(options: { db: Db; userId: string }) {
  const { db, userId } = options;
  return db
    .select({ id: examTries.id, courseId: examTries.courseId })
    .from(examTries)
    .where(and(eq(examTries.userId, userId), eq(examTries.status, "passed")))
    .all();
}

/** One of the learner's tries, or undefined (another learner's try reads as missing). */
export function findMyTry(options: { db: Db; userId: string; tryId: string }) {
  const { db, userId, tryId } = options;
  return db.select(tryColumns).from(examTries).where(and(eq(examTries.id, tryId), eq(examTries.userId, userId))).get();
}

/** Open tries whose answers stopped counting before `acceptedBefore` (deadline + grace), oldest deadline first. */
export function listExpiredOpenTries(options: { db: Db; deadlineBefore: number; limit: number }) {
  const { db, deadlineBefore, limit } = options;
  return db
    .select(tryColumns)
    .from(examTries)
    .where(and(eq(examTries.status, "open"), lt(examTries.deadlineAt, deadlineBefore)))
    .orderBy(asc(examTries.deadlineAt))
    .limit(limit)
    .all();
}

/**
 * A try's questions as the learner sees them: the copied content and the saved answer, by position. Another learner's
 * try reads as empty.
 */
export function listTryQuestionsForLearner(options: { db: Db; userId: string; tryId: string }) {
  const { db, userId, tryId } = options;
  const myTry = db.select({ id: examTries.id }).from(examTries).where(and(eq(examTries.id, tryId), eq(examTries.userId, userId)));
  return db
    .select({ position: examTryQuestions.position, contentJson: examTryQuestions.contentJson, answerJson: examTryQuestions.answerJson })
    .from(examTryQuestions)
    .where(inArray(examTryQuestions.tryId, myTry))
    .orderBy(asc(examTryQuestions.position))
    .all();
}

export interface NewTryValues {
  id: string;
  userId: string;
  courseId: string;
  tryNumber: number;
  questionCount: number;
  passPercent: number;
  startedAt: number;
  deadlineAt: number;
}

/**
 * A new open try. The unique indexes refuse a second open try and a second try with the same number, so of two racing
 * starts one fails and returns the other's try.
 */
export function insertTryStatement(options: NewTryValues & { db: Db }) {
  const { db, ...values } = options;
  return db.insert(examTries).values({ ...values, status: "open" });
}

export interface SaveAnswerOptions {
  db: Db;
  userId: string;
  tryId: string;
  position: number;
  /** The answer as JSON, or null to clear it. */
  answerJson: string | null;
  /** The latest time an answer still counts: the deadline plus the grace. */
  graceMs: number;
  now: number;
  /** A condition on the try's course, from the courses feature: its exam is still on (M21). */
  courseCondition: (courseId: AnyColumn) => SQL;
}

/**
 * Saves one answer, only while the try is the caller's, still open, `now` is at most deadline + grace (agreed), and
 * its course's exam is on (M21). Zero rows changed means it is closed, not theirs, or the exam is off; the service's
 * guard turns that into 409 EXAM_TRY_CLOSED (or 404 COURSE_HAS_NO_EXAM).
 */
export function saveAnswerStatement(options: SaveAnswerOptions) {
  const { db, userId, tryId, position, answerJson, graceMs, now, courseCondition } = options;
  return db
    .update(examTryQuestions)
    .set({ answerJson, answeredAt: answerJson === null ? null : now })
    .where(
      and(
        eq(examTryQuestions.tryId, tryId),
        eq(examTryQuestions.position, position),
        sql`exists (select 1 from ${examTries} where ${examTries.id} = ${tryId} and ${examTries.userId} = ${userId} and ${examTries.status} = 'open' and ${examTries.deadlineAt} + ${graceMs} >= ${now} and ${courseCondition(examTries.courseId)})`,
      ),
    );
}

export interface CloseTryOptions {
  db: Db;
  tryId: string;
  status: "passed" | "failed";
  closedBy: "submit" | "deadline";
  closedAt: number;
  correctCount: number;
  scorePercent: number;
  sectionScoresJson: string;
}

/**
 * Closes an open try with its grade, once: a closed try never reopens or changes. Zero rows changed means another
 * request closed it first (a double submit, or a read racing the sweep); the service's guard rolls the batch back.
 */
export function closeTryStatement(options: CloseTryOptions) {
  const { db, tryId, ...values } = options;
  return db.update(examTries).set(values).where(and(eq(examTries.id, tryId), eq(examTries.status, "open")));
}

/** Marks each question of a closed try right or wrong. `correctPositions` go in as one JSON parameter (D1's 100 limit). */
export function markCorrectStatement(options: { db: Db; tryId: string; correctPositions: number[] }) {
  const { db, tryId, correctPositions } = options;
  return db
    .update(examTryQuestions)
    .set({ isCorrect: sql`${examTryQuestions.position} in (select value from json_each(${JSON.stringify(correctPositions)}))` })
    .where(eq(examTryQuestions.tryId, tryId));
}

// Author stats (plan M13): counts over every learner's tries of the author's own courses (M27). Open tries are left out
// of the pass rate.

export interface TryStatsOptions {
  db: Db;
  courseIds: string[];
}

/** One JSON parameter for any number of ids (D1 takes at most 100 bound parameters). */
function tryInCourses(courseIds: string[]) {
  return sql`${examTries.courseId} in (select value from json_each(${JSON.stringify(courseIds)}))`;
}

/** Per course: passed tries, closed tries (passed or failed) and learners with a passed try. */
export function countTriesByCourse(options: TryStatsOptions) {
  const { db, courseIds } = options;
  return db
    .select({
      courseId: examTries.courseId,
      passedTries: sql<number>`coalesce(sum(case when ${examTries.status} = 'passed' then 1 else 0 end), 0)`,
      closedTries: sql<number>`coalesce(sum(case when ${examTries.status} in ('passed', 'failed') then 1 else 0 end), 0)`,
      passedLearners: sql<number>`count(distinct case when ${examTries.status} = 'passed' then ${examTries.userId} end)`,
    })
    .from(examTries)
    .where(tryInCourses(courseIds))
    .groupBy(examTries.courseId)
    .all();
}

/** Learners with a passed try in any of these courses, each counted once. */
export async function countAllPassedLearners(options: TryStatsOptions) {
  const { db, courseIds } = options;
  const row = await db
    .select({ learners: sql<number>`count(distinct ${examTries.userId})` })
    .from(examTries)
    .where(and(eq(examTries.status, "passed"), tryInCourses(courseIds)))
    .get();
  return row?.learners ?? 0;
}
