import type { BadgeId } from "#shared/points";
import { ownsCourse } from "#server/auth/actor";
import type { Actor } from "#server/auth/actor";
import type { BatchStep } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { newId } from "#server/utils/ids";
import type { SQLWrapper } from "drizzle-orm";
import {
  addEventToStatsStatement,
  addEventToWeeklyStatement,
  countAllTimeAbove,
  countWeeklyAbove,
  findLearnerStats,
  findReplayDone,
  findWeeklyRow,
  insertLedgerBadgeStatement,
  insertPointEventStatement,
  insertReplayDoneStatement,
  insertStreakBadgeStatement,
  insertStreakDayStatement,
  insertWeeklyTopBadgesStatement,
  listAllTimeTop,
  listBadges,
  listWeeklyTop,
  updateStreakStatement,
  WEEKLY_TOP_ROWS_PER_STATEMENT,
} from "./points.repository";
import type { BoardRow } from "./points.repository";
import {
  awardDates,
  boardWeeks,
  COURSES_FOR_BADGE,
  DAILY_CAPPED_REASONS,
  isDailyCapped,
  LESSON_AWARDS_PER_DAY,
  POINT_VALUES,
  replayAwards,
  shownStreak,
  STREAK_BADGES,
} from "./points.rules";
import type { LearningReason, ReplayAward } from "./points.rules";

export interface PointAwardOptions {
  db: Db;
  /** The session's actor. The user id and the verified flag both come from it, never from the client. */
  actor: Actor;
  /** Who owns the course the action belongs to (M27): they are never paid for their own course. */
  courseOwnerId: string;
  reason: LearningReason;
  /** Lesson id for lesson_done and quiz_first_pass, course id for course_done. */
  itemKey: string;
  now: number;
  /**
   * False when the action didn't happen today, now: a certificate issued late (after verifying, or on a page read
   * after the sweep closed the try). The award then moves no streak and pays no streak day, because a streak day needs
   * a real learning action that day (spec "Points and fair play"). Default true.
   */
  payStreak?: boolean;
}

/** Learners who may be paid: a verified email. */
function paidLearnerId(actor: Actor) {
  if (actor.kind !== "user" || !actor.emailVerified) return null;
  return actor.userId;
}

interface ActionStepsOptions {
  db: Db;
  userId: string;
  eventId: string;
  reason: LearningReason;
  itemKey: string;
  now: number;
}

/** The ledger row of one learning action and the two totals it moves (only if the row was really inserted). */
function actionSteps(options: ActionStepsOptions) {
  const { db, userId, eventId, reason, itemKey, now } = options;
  const { today, weekStart } = awardDates(now);
  return [
    insertPointEventStatement({
      db,
      id: eventId,
      userId,
      reason,
      itemKey,
      points: POINT_VALUES[reason],
      localDate: today,
      weekStart,
      now,
      dailyCap: isDailyCapped(reason) ? { reasons: DAILY_CAPPED_REASONS, perDay: LESSON_AWARDS_PER_DAY } : undefined,
    }),
    addEventToWeeklyStatement({ db, eventId }),
    addEventToStatsStatement({ db, eventId }),
  ];
}

/** Ledger badges carry their own condition, so each statement is a no-op until it holds and after it was given. */
function ledgerBadgeSteps(options: { db: Db; userId: string; now: number }) {
  const { db, userId, now } = options;
  return [
    insertLedgerBadgeStatement({
      db,
      userId,
      badge: "first_lesson",
      reasons: ["lesson_done", "quiz_first_pass"],
      atLeast: 1,
      now,
    }),
    insertLedgerBadgeStatement({ db, userId, badge: "first_course", reasons: ["course_done"], atLeast: 1, now }),
    insertLedgerBadgeStatement({
      db,
      userId,
      badge: "courses_5",
      reasons: ["course_done"],
      atLeast: COURSES_FOR_BADGE,
      now,
    }),
  ];
}

/**
 * The statements that pay one learning action, for the caller's own batch (the one that records the action),
 * so the action and its points commit together or not at all.
 *
 * Learners without a verified email are paid nothing and nothing is written: no ledger row, totals, streak or
 * badge (spec.md "Accounts and profile"; open-questions answer, Dec 11). Their earlier actions are paid when they
 * verify (pointReplaySteps), with no streak back-pay.
 *
 * A course's owner is paid nothing for it either: what they do there is a preview, which must never earn points, a
 * streak, a badge or a leaderboard place (owner's decision, Dec 11, M8). On other authors' courses an author is paid like
 * any learner (M27, decision 0067).
 *
 * A lesson (video, document or quiz) is paid only while the learner has fewer than LESSON_AWARDS_PER_DAY lessons paid
 * today (M12, decision 0033).
 *
 * Safe to run twice: a repeat of the same (learner, reason, item) hits the ledger key, and every later statement
 * is guarded by that ledger row's id, so totals, streak and streak day move once.
 */
export function pointAwardSteps(options: PointAwardOptions): BatchStep[] {
  const { db, actor, courseOwnerId, reason, itemKey, now, payStreak = true } = options;
  const userId = paidLearnerId(actor);
  if (userId === null || ownsCourse({ actor, ownerId: courseOwnerId })) return [];
  const { today, yesterday, weekStart } = awardDates(now);
  const actionEventId = newId();
  const streakEventId = newId();

  const streakStatements = payStreak
    ? [
        updateStreakStatement({ db, userId, eventId: actionEventId, today, yesterday }),
        insertStreakDayStatement({
          db,
          id: streakEventId,
          userId,
          points: POINT_VALUES.streak_day,
          today,
          weekStart,
          now,
        }),
        addEventToWeeklyStatement({ db, eventId: streakEventId }),
        addEventToStatsStatement({ db, eventId: streakEventId }),
      ]
    : [];
  const statements = [
    ...actionSteps({ db, userId, eventId: actionEventId, reason, itemKey, now }),
    ...streakStatements,
    ...ledgerBadgeSteps({ db, userId, now }),
    ...(payStreak ? STREAK_BADGES.map(({ badge, days }) => insertStreakBadgeStatement({ db, userId, badge, days, now })) : []),
  ];
  return statements.map((statement) => ({ statement }));
}

export interface PointReplayOptions {
  db: Db;
  /** The session's actor, verified by now. */
  actor: Actor;
  /** Everything the learner did before verifying. replayAwards picks what is paid. */
  awards: readonly ReplayAward[];
  now: number;
}

/**
 * The statements that pay, once a learner has verified their email, what they earned before (decision 0006): each
 * award at its own value (a quiz first pass 20, a lesson 5), in the week they verify, with no streak and no streak day
 * (agreed: no streak back-pay). Lessons count toward the day's lesson cap like any other (replayAwards).
 *
 * Always ends with the learner's replay mark, also when nothing is owed, so isReplayOwed knows it ran.
 *
 * Safe to run twice: the same awards hit the ledger key, and every total is guarded by its own ledger row's id.
 */
export function pointReplaySteps(options: PointReplayOptions): BatchStep[] {
  const { db, actor, awards, now } = options;
  const userId = paidLearnerId(actor);
  if (userId === null) return [];
  const paid = replayAwards(awards);
  const statements = [
    ...paid.flatMap((award) => actionSteps({ db, userId, eventId: newId(), reason: award.reason, itemKey: award.itemKey, now })),
    ...(paid.length > 0 ? ledgerBadgeSteps({ db, userId, now }) : []),
    insertReplayDoneStatement({ db, userId, now }),
  ];
  return statements.map((statement) => ({ statement }));
}

/**
 * True when a verified learner's verify replay hasn't run yet: the hook at verification failed (it only logs), or they
 * verified before M12. The caller then runs it again; it pays each award once whenever it runs.
 */
export async function isReplayOwed(options: { db: Db; actor: Actor }) {
  const { db, actor } = options;
  const userId = paidLearnerId(actor);
  if (userId === null) return false;
  return (await findReplayDone({ db, userId })) === undefined;
}

export interface PointsSummary {
  totalPoints: number;
  weekPoints: number;
  /** The streak to show today: 0 once a day was missed. */
  currentStreak: number;
  longestStreak: number;
  badges: { badge: BadgeId; awardedAt: number; weekStart: string | null }[];
}

/** The learner's points, this week's points, streak and badges, for My learning. Zeros before the first award. */
export async function getPointsSummary(options: { db: Db; userId: string; now: number }): Promise<PointsSummary> {
  const { db, userId, now } = options;
  const { thisWeek } = boardWeeks(now);
  const [stats, week, badges] = await Promise.all([
    findLearnerStats({ db, userId }),
    findWeeklyRow({ db, userId, weekStart: thisWeek }),
    listBadges({ db, userId }),
  ]);
  return {
    totalPoints: stats?.totalPoints ?? 0,
    weekPoints: week?.points ?? 0,
    currentStreak: stats ? shownStreak({ currentStreak: stats.currentStreak, lastActiveDate: stats.lastActiveDate, now }) : 0,
    longestStreak: stats?.longestStreak ?? 0,
    badges,
  };
}

/** Which board: one Cambodia week's (its Monday), or all time. */
export type Board = { kind: "weekly"; weekStart: string } | { kind: "allTime" };

export interface BoardOptions {
  db: Db;
  board: Board;
  /** User ids that may appear, from the profiles feature (visibleLearnerIds). */
  visibleUserIds: SQLWrapper;
}

/** The board's visible top `limit`, in rank order (rank = index + 1). */
export function listBoardTop(options: BoardOptions & { limit: number }): Promise<BoardRow[]> {
  const { db, board, visibleUserIds, limit } = options;
  return board.kind === "weekly"
    ? listWeeklyTop({ db, visibleUserIds, weekStart: board.weekStart, limit })
    : listAllTimeTop({ db, visibleUserIds, limit });
}

/**
 * The learner's place on the board: their points and rank among the visible rows, or null when they have no points
 * there. The caller checks that the learner is visible: a hidden learner has no rank.
 */
export async function findBoardPlace(options: BoardOptions & { userId: string }) {
  const { db, board, visibleUserIds, userId } = options;
  const row = board.kind === "weekly"
    ? await findWeeklyRow({ db, userId, weekStart: board.weekStart })
    : await findLearnerStats({ db, userId }).then((stats) =>
        stats ? { userId, points: stats.totalPoints, reachedAt: stats.totalReachedAt } : undefined);
  if (!row || row.points <= 0) return null;
  const above = board.kind === "weekly"
    ? await countWeeklyAbove({ db, visibleUserIds, row, weekStart: board.weekStart })
    : await countAllTimeAbove({ db, visibleUserIds, row });
  return { points: row.points, rank: above + 1 };
}

export interface WeeklyTopBadgeOptions {
  db: Db;
  /** Last week's visible top 10, from listBoardTop. */
  userIds: readonly string[];
  weekStart: string;
  now: number;
}

/** The statement giving weekly_top_10 to last week's top 10 (the Monday job). Given once per learner, ever. */
export function weeklyTopBadgeSteps(options: WeeklyTopBadgeOptions): BatchStep[] {
  const { db, userIds, weekStart, now } = options;
  const steps: BatchStep[] = [];
  for (let start = 0; start < userIds.length; start += WEEKLY_TOP_ROWS_PER_STATEMENT) {
    const chunk = userIds.slice(start, start + WEEKLY_TOP_ROWS_PER_STATEMENT);
    steps.push({ statement: insertWeeklyTopBadgesStatement({ db, userIds: chunk, weekStart, now }) });
  }
  return steps;
}
