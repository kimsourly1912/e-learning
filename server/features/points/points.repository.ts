import { and, count, eq, exists, gte, inArray, isNull, lt, or, sql } from "drizzle-orm";
import { learnerStats, pointEvents, userBadges, weeklyPoints } from "#server/db/schema/points";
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
}

/** The ledger row. A repeat of (user, reason, item) changes nothing. */
export function insertPointEventStatement(options: InsertPointEventOptions) {
  const { db, id, userId, reason, itemKey, points, localDate, weekStart, now } = options;
  return db
    .insert(pointEvents)
    .values({ id, userId, reason, itemKey, points, localDate, weekStart, createdAt: now })
    .onConflictDoNothing({ target: [pointEvents.userId, pointEvents.reason, pointEvents.itemKey] });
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

function eventExists(db: Db, eventId: string) {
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
        eventExists(db, eventId),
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
