import { sql } from "drizzle-orm";
import { check, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { BADGE_IDS } from "#shared/points";
import { user } from "./auth";

// Points, streaks and badges (data-model.md "Points, streaks, badges and leaderboards").
// point_events is the truth; weekly_points and learner_stats are running totals moved in the same batch as each
// award, and scripts/rebuild-point-totals.sql can rebuild them from the ledger. Only the points feature writes here.

export const POINT_REASONS = ["lesson_done", "quiz_first_pass", "course_done", "streak_day"] as const;
export const BADGES = BADGE_IDS;

export const pointEvents = sqliteTable(
  "point_events",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    reason: text("reason", { enum: POINT_REASONS }).notNull(),
    // Lesson id, course id, or the Cambodia date for streak_day. No foreign key: points survive a removed lesson.
    itemKey: text("item_key").notNull(),
    points: integer("points").notNull(),
    localDate: text("local_date").notNull(),
    weekStart: text("week_start").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    check("point_events_reason", sql`${table.reason} in ('lesson_done', 'quiz_first_pass', 'course_done', 'streak_day')`),
    check("point_events_points", sql`${table.points} between 1 and 1000`),
    // Once per learner per item: a double click or a retry hits this key and pays nothing.
    uniqueIndex("point_events_once_unique").on(table.userId, table.reason, table.itemKey),
    index("point_events_mine_idx").on(table.userId, sql`${table.createdAt} desc`),
  ],
);

export const weeklyPoints = sqliteTable(
  "weekly_points",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    // The Monday of the Cambodia week, "YYYY-MM-DD".
    weekStart: text("week_start").notNull(),
    points: integer("points").notNull(),
    // When the total last changed. The earlier time wins a tie.
    reachedAt: integer("reached_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.weekStart] }),
    check("weekly_points_points", sql`${table.points} >= 0`),
    index("weekly_points_board_idx").on(table.weekStart, sql`${table.points} desc`, table.reachedAt),
  ],
);

export const learnerStats = sqliteTable(
  "learner_stats",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    totalPoints: integer("total_points").notNull().default(0),
    totalReachedAt: integer("total_reached_at").notNull(),
    currentStreak: integer("current_streak").notNull().default(0),
    longestStreak: integer("longest_streak").notNull().default(0),
    // Cambodia date of the last real learning action.
    lastActiveDate: text("last_active_date"),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    check("learner_stats_total_points", sql`${table.totalPoints} >= 0`),
    check(
      "learner_stats_streaks",
      sql`${table.longestStreak} >= ${table.currentStreak} and ${table.currentStreak} >= 0`,
    ),
    index("learner_stats_board_idx").on(sql`${table.totalPoints} desc`, table.totalReachedAt),
  ],
);

// One row per learner whose verify replay has run (M12 review). No row for a verified learner means the replay is
// still owed (the verify hook failed, or they verified before M12), so the next My learning read or lesson open runs it.
export const pointReplays = sqliteTable("point_replays", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  replayedAt: integer("replayed_at").notNull(),
});

export const userBadges = sqliteTable(
  "user_badges",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    badge: text("badge", { enum: BADGES }).notNull(),
    awardedAt: integer("awarded_at").notNull(),
    // Only for weekly_top_10: the week it was first earned.
    weekStart: text("week_start"),
  },
  (table) => [
    // Each badge is awarded once.
    primaryKey({ columns: [table.userId, table.badge] }),
    check(
      "user_badges_badge",
      sql`${table.badge} in ('first_lesson', 'first_course', 'streak_7', 'streak_30', 'courses_5', 'weekly_top_10')`,
    ),
    check("user_badges_week_start", sql`(${table.badge} = 'weekly_top_10') = (${table.weekStart} is not null)`),
  ],
);
