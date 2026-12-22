import { and, asc, count, desc, eq, exists, gt, gte, inArray, isNull, lt, or, sql } from "drizzle-orm";
import type { SQLWrapper } from "drizzle-orm";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { learnerStats, pointEvents, pointReplays, userBadges, weeklyPoints } from "#server/db/schema/points";
import type { Db } from "#server/utils/db";

// Reads run; writes return statements for runBatch (data-model.md "How an award is written").
// Every total moves only if this request's ledger row was really inserted: the totals are INSERT ... SELECT from
// point_events WHERE id = :eventId, so a repeat (the ledger row hit the unique key) selects nothing and moves nothing.
// Times only move forward (max): a request that committed after a later one can't set reached_at back, so the live
// totals always equal what scripts/rebuild-point-totals.sql works out from the ledger.
// Query builders only, no raw SQL with parameters: drizzle 0.45's D1 batch crashes on those (decision 0012).

type PointReason = (typeof pointEvents.$inferInsert)["reason"];
type Badge = (typeof userBadges.$inferInsert)["badge"];

export interface InsertPointEventOptions {
  db: Db;
  id: string;
  userId: string;
  reason: PointReason;
  itemKey: string;
  points: number;
  localDate: string;
  weekStart: string;
  now: number;
  /** Write the row only while the learner has fewer than `perDay` rows of these reasons on `localDate`. */
  dailyCap?: { reasons: readonly PointReason[]; perDay: number };
}

/**
 * The ledger row. A repeat of (user, reason, item) changes nothing. With `dailyCap`, the row is written only while the
 * learner has fewer than `perDay` rows of the capped reasons on this Cambodia day (the daily lesson cap, M12): the count and
 * the insert are one statement, and D1 runs one write at a time, so two tabs can't both take the last place.
 */
export function insertPointEventStatement(options: InsertPointEventOptions) {
  const { db, id, userId, reason, itemKey, points, localDate, weekStart, now, dailyCap } = options;
  const target = { target: [pointEvents.userId, pointEvents.reason, pointEvents.itemKey] };
  if (dailyCap === undefined) {
    return db
      .insert(pointEvents)
      .values({ id, userId, reason, itemKey, points, localDate, weekStart, createdAt: now })
      .onConflictDoNothing(target);
  }
  const paidToday = db
    .select({ count: count() })
    .from(pointEvents)
    .where(and(eq(pointEvents.userId, userId), inArray(pointEvents.reason, [...dailyCap.reasons]), eq(pointEvents.localDate, localDate)));
  return db
    .insert(pointEvents)
    .select(
      db
        .select({
          id: sql<string>`${id}`.as("id"),
          userId: sql<string>`${userId}`.as("user_id"),
          reason: sql<PointReason>`${reason}`.as("reason"),
          itemKey: sql<string>`${itemKey}`.as("item_key"),
          points: sql<number>`${points}`.as("points"),
          localDate: sql<string>`${localDate}`.as("local_date"),
          weekStart: sql<string>`${weekStart}`.as("week_start"),
          createdAt: sql<number>`${now}`.as("created_at"),
        })
        .from(sql`(select 1)`)
        .where(sql`(${paidToday}) < ${dailyCap.perDay}`),
    )
    .onConflictDoNothing(target);
}

export interface EventTotalsOptions {
  db: Db;
  eventId: string;
}

/** Adds the ledger row's points to its week's total, only if the row with this id exists. */
export function addEventToWeeklyStatement(options: EventTotalsOptions) {
  const { db, eventId } = options;
  return db
    .insert(weeklyPoints)
    .select(
      db
        .select({
          userId: pointEvents.userId,
          weekStart: pointEvents.weekStart,
          points: pointEvents.points,
          reachedAt: pointEvents.createdAt,
        })
        .from(pointEvents)
        .where(eq(pointEvents.id, eventId)),
    )
    .onConflictDoUpdate({
      target: [weeklyPoints.userId, weeklyPoints.weekStart],
      set: {
        points: sql`${weeklyPoints.points} + excluded.points`,
        reachedAt: sql`max(${weeklyPoints.reachedAt}, excluded.reached_at)`,
      },
    });
}

/** Adds the ledger row's points to the all-time total (making the stats row if needed), only if the row exists. */
export function addEventToStatsStatement(options: EventTotalsOptions) {
  const { db, eventId } = options;
  return db
    .insert(learnerStats)
    .select(
      db
        .select({
          userId: pointEvents.userId,
          totalPoints: pointEvents.points,
          totalReachedAt: pointEvents.createdAt,
          currentStreak: sql<number>`0`.as("current_streak"),
          longestStreak: sql<number>`0`.as("longest_streak"),
          lastActiveDate: sql<string | null>`null`.as("last_active_date"),
          updatedAt: pointEvents.createdAt,
        })
        .from(pointEvents)
        .where(eq(pointEvents.id, eventId)),
    )
    .onConflictDoUpdate({
      target: learnerStats.userId,
      set: {
        totalPoints: sql`${learnerStats.totalPoints} + excluded.total_points`,
        totalReachedAt: sql`max(${learnerStats.totalReachedAt}, excluded.total_reached_at)`,
        updatedAt: sql`max(${learnerStats.updatedAt}, excluded.updated_at)`,
      },
    });
}

interface EventExistsOptions {
  db: Db;
  eventId: string;
}

function eventExists(options: EventExistsOptions) {
  const { db, eventId } = options;
  return exists(db.select({ id: pointEvents.id }).from(pointEvents).where(eq(pointEvents.id, eventId)));
}

export interface UpdateStreakOptions {
  db: Db;
  userId: string;
  /** The learning action's ledger row: no new action, no streak change. */
  eventId: string;
  today: string;
  yesterday: string;
}

/**
 * One statement that reads and writes the streak at once, so two actions in the same second add one day.
 * SET expressions all see the old row, so longest_streak compares against the new streak worked out from it.
 * Only moves forward: a day already counted (or a later one, from a request that straddled midnight and
 * committed last) changes nothing. updated_at was already moved by addEventToStatsStatement for the same event.
 */
export function updateStreakStatement(options: UpdateStreakOptions) {
  const { db, userId, eventId, today, yesterday } = options;
  const nextStreak = sql`case when ${learnerStats.lastActiveDate} = ${yesterday} then ${learnerStats.currentStreak} + 1 else 1 end`;
  return db
    .update(learnerStats)
    .set({
      currentStreak: nextStreak,
      longestStreak: sql`max(${learnerStats.longestStreak}, ${nextStreak})`,
      lastActiveDate: today,
    })
    .where(
      and(
        eq(learnerStats.userId, userId),
        or(isNull(learnerStats.lastActiveDate), lt(learnerStats.lastActiveDate, today)),
        eventExists({ db, eventId }),
      ),
    );
}

export interface InsertStreakDayOptions {
  db: Db;
  id: string;
  userId: string;
  points: number;
  today: string;
  weekStart: string;
  now: number;
}

/**
 * The streak_day ledger row for today, only once the streak has counted today (last_active_date = today, which only
 * updateStreakStatement sets). The ledger key (item_key = today) pays it once a day. A repeated action can't pay it:
 * the streak update didn't run for it, so either today was already counted (and paid) or last_active_date isn't today.
 */
export function insertStreakDayStatement(options: InsertStreakDayOptions) {
  const { db, id, userId, points, today, weekStart, now } = options;
  return db
    .insert(pointEvents)
    .select(
      db
        .select({
          id: sql<string>`${id}`.as("id"),
          userId: learnerStats.userId,
          reason: sql<"streak_day">`'streak_day'`.as("reason"),
          itemKey: sql<string>`${today}`.as("item_key"),
          points: sql<number>`${points}`.as("points"),
          localDate: sql<string>`${today}`.as("local_date"),
          weekStart: sql<string>`${weekStart}`.as("week_start"),
          createdAt: sql<number>`${now}`.as("created_at"),
        })
        .from(learnerStats)
        .where(and(eq(learnerStats.userId, userId), eq(learnerStats.lastActiveDate, today))),
    )
    .onConflictDoNothing({ target: [pointEvents.userId, pointEvents.reason, pointEvents.itemKey] });
}

export interface BadgeOptions {
  db: Db;
  userId: string;
  badge: Badge;
  now: number;
}

export interface LedgerBadgeOptions extends BadgeOptions {
  reasons: PointReason[];
  /** How many ledger rows with these reasons the learner needs. */
  atLeast: number;
}

/** Gives the badge once the learner has enough ledger rows with these reasons. Given once (primary key). */
export function insertLedgerBadgeStatement(options: LedgerBadgeOptions) {
  const { db, userId, badge, reasons, atLeast, now } = options;
  return db
    .insert(userBadges)
    .select(
      db
        .select({
          userId: pointEvents.userId,
          badge: sql<Badge>`${badge}`.as("badge"),
          awardedAt: sql<number>`${now}`.as("awarded_at"),
          weekStart: sql<string | null>`null`.as("week_start"),
        })
        .from(pointEvents)
        .where(and(eq(pointEvents.userId, userId), inArray(pointEvents.reason, reasons)))
        .groupBy(pointEvents.userId)
        .having(gte(count(), atLeast)),
    )
    .onConflictDoNothing({ target: [userBadges.userId, userBadges.badge] });
}

export interface StreakBadgeOptions extends BadgeOptions {
  days: number;
}

/** Gives the badge once the current streak reaches `days`. Given once (primary key). */
export function insertStreakBadgeStatement(options: StreakBadgeOptions) {
  const { db, userId, badge, days, now } = options;
  return db
    .insert(userBadges)
    .select(
      db
        .select({
          userId: learnerStats.userId,
          badge: sql<Badge>`${badge}`.as("badge"),
          awardedAt: sql<number>`${now}`.as("awarded_at"),
          weekStart: sql<string | null>`null`.as("week_start"),
        })
        .from(learnerStats)
        .where(and(eq(learnerStats.userId, userId), gte(learnerStats.currentStreak, days))),
    )
    .onConflictDoNothing({ target: [userBadges.userId, userBadges.badge] });
}

export interface WeeklyTopBadgesOptions {
  db: Db;
  userIds: readonly string[];
  /** The week the learners were in the top 10. */
  weekStart: string;
  now: number;
}

/** WEEKLY_TOP_ROWS_PER_STATEMENT rows of 4 parameters stay well under D1's 100 bound parameters a statement. */
export const WEEKLY_TOP_ROWS_PER_STATEMENT = 10;

/** Gives weekly_top_10 to these learners (at most 10). A learner who has it keeps the first week (primary key). */
export function insertWeeklyTopBadgesStatement(options: WeeklyTopBadgesOptions) {
  const { db, userIds, weekStart, now } = options;
  if (userIds.length === 0 || userIds.length > WEEKLY_TOP_ROWS_PER_STATEMENT) {
    throw new Error(`weekly_top_10 takes 1 to ${WEEKLY_TOP_ROWS_PER_STATEMENT} learners, got ${userIds.length}`);
  }
  return db
    .insert(userBadges)
    .values(userIds.map((userId) => ({ userId, badge: "weekly_top_10" as const, awardedAt: now, weekStart })))
    .onConflictDoNothing({ target: [userBadges.userId, userBadges.badge] });
}

// Board reads (data-model.md "Board queries"). Who may appear comes in as `visibleUserIds`, a subquery of user ids
// from the profiles feature (learners with a profile who aren't hidden), so this file never reads another feature's
// table and hiding takes effect on the next read. Order: more points first, then who reached the score first, then the
// user id, so two rows with the same points and the same millisecond still have one fixed order.

export interface BoardTopOptions {
  db: Db;
  visibleUserIds: SQLWrapper;
  limit: number;
}

export interface WeeklyBoardTopOptions extends BoardTopOptions {
  weekStart: string;
}

export interface BoardRow {
  userId: string;
  points: number;
  reachedAt: number;
}

/** The week's visible top `limit`, in board order. */
export function listWeeklyTop(options: WeeklyBoardTopOptions): Promise<BoardRow[]> {
  const { db, visibleUserIds, weekStart, limit } = options;
  return db
    .select({ userId: weeklyPoints.userId, points: weeklyPoints.points, reachedAt: weeklyPoints.reachedAt })
    .from(weeklyPoints)
    .where(and(eq(weeklyPoints.weekStart, weekStart), gt(weeklyPoints.points, 0), inArray(weeklyPoints.userId, visibleUserIds)))
    .orderBy(desc(weeklyPoints.points), asc(weeklyPoints.reachedAt), asc(weeklyPoints.userId))
    .limit(limit)
    .all();
}

/** The all-time visible top `limit`, in board order. */
export function listAllTimeTop(options: BoardTopOptions): Promise<BoardRow[]> {
  const { db, visibleUserIds, limit } = options;
  return db
    .select({ userId: learnerStats.userId, points: learnerStats.totalPoints, reachedAt: learnerStats.totalReachedAt })
    .from(learnerStats)
    .where(and(gt(learnerStats.totalPoints, 0), inArray(learnerStats.userId, visibleUserIds)))
    .orderBy(desc(learnerStats.totalPoints), asc(learnerStats.totalReachedAt), asc(learnerStats.userId))
    .limit(limit)
    .all();
}

export interface RankAboveOptions {
  db: Db;
  visibleUserIds: SQLWrapper;
  row: BoardRow;
}

/** How many visible rows of the week come before this one in board order. The rank is this + 1. */
export async function countWeeklyAbove(options: RankAboveOptions & { weekStart: string }) {
  const { db, visibleUserIds, row, weekStart } = options;
  const [result] = await db
    .select({ count: count() })
    .from(weeklyPoints)
    .where(
      and(
        eq(weeklyPoints.weekStart, weekStart),
        before({ points: weeklyPoints.points, reachedAt: weeklyPoints.reachedAt, userId: weeklyPoints.userId, row }),
        inArray(weeklyPoints.userId, visibleUserIds),
      ),
    )
    .all();
  return result?.count ?? 0;
}

/** How many visible all-time rows come before this one in board order. The rank is this + 1. */
export async function countAllTimeAbove(options: RankAboveOptions) {
  const { db, visibleUserIds, row } = options;
  const [result] = await db
    .select({ count: count() })
    .from(learnerStats)
    .where(
      and(
        before({ points: learnerStats.totalPoints, reachedAt: learnerStats.totalReachedAt, userId: learnerStats.userId, row }),
        inArray(learnerStats.userId, visibleUserIds),
      ),
    )
    .all();
  return result?.count ?? 0;
}

function before(options: { points: SQLiteColumn; reachedAt: SQLiteColumn; userId: SQLiteColumn; row: BoardRow }) {
  const { points, reachedAt, userId, row } = options;
  return or(
    gt(points, row.points),
    and(eq(points, row.points), lt(reachedAt, row.reachedAt)),
    and(eq(points, row.points), eq(reachedAt, row.reachedAt), lt(userId, row.userId)),
  );
}

/** The learner's row of a week, if they earned points that week. */
export function findWeeklyRow(options: { db: Db; userId: string; weekStart: string }): Promise<BoardRow | undefined> {
  const { db, userId, weekStart } = options;
  return db
    .select({ userId: weeklyPoints.userId, points: weeklyPoints.points, reachedAt: weeklyPoints.reachedAt })
    .from(weeklyPoints)
    .where(and(eq(weeklyPoints.userId, userId), eq(weeklyPoints.weekStart, weekStart)))
    .get();
}

/** The learner's running totals and streak, if they ever earned points. */
export function findLearnerStats(options: { db: Db; userId: string }) {
  const { db, userId } = options;
  return db.select().from(learnerStats).where(eq(learnerStats.userId, userId)).get();
}

/** The learner's badges, oldest first. */
export function listBadges(options: { db: Db; userId: string }) {
  const { db, userId } = options;
  return db
    .select({ badge: userBadges.badge, awardedAt: userBadges.awardedAt, weekStart: userBadges.weekStart })
    .from(userBadges)
    .where(eq(userBadges.userId, userId))
    .orderBy(asc(userBadges.awardedAt), asc(userBadges.badge))
    .all();
}

/** Marks the learner's verify replay as run. A repeat changes nothing (the first time stays). */
export function insertReplayDoneStatement(options: { db: Db; userId: string; now: number }) {
  const { db, userId, now } = options;
  return db.insert(pointReplays).values({ userId, replayedAt: now }).onConflictDoNothing({ target: pointReplays.userId });
}

/** The learner's replay mark, if the verify replay has run. */
export function findReplayDone(options: { db: Db; userId: string }) {
  const { db, userId } = options;
  return db.select({ replayedAt: pointReplays.replayedAt }).from(pointReplays).where(eq(pointReplays.userId, userId)).get();
}
