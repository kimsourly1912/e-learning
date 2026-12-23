import { COURSE_REPORT_REASONS } from "#shared/course-reports";
import { sql } from "drizzle-orm";
import { check, index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";
import { user } from "./auth";
import { courses } from "./courses";

// Nickname reports (data-model.md "nickname_reports"; plan M12). A learner flags a bad nickname from the leaderboard;
// the author dismisses the report or resets the nickname to a starting one. Only the reports feature writes here.

export const REPORT_STATUSES = ["open", "dismissed", "actioned"] as const;

export const nicknameReports = sqliteTable(
  "nickname_reports",
  {
    id: text("id").primaryKey(),
    // Cascade: a deleted learner needs no review.
    reportedUserId: text("reported_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    // Set null: the report stays for the author if the reporter's account is deleted.
    reporterUserId: text("reporter_user_id").references(() => user.id, { onDelete: "set null" }),
    // The nickname as reported, so the author sees what was flagged even if it changed since.
    nickname: text("nickname").notNull(),
    status: text("status", { enum: REPORT_STATUSES }).notNull().default("open"),
    createdAt: integer("created_at").notNull(),
    resolvedAt: integer("resolved_at"),
  },
  (table) => [
    check("nickname_reports_status", sql`${table.status} in ('open', 'dismissed', 'actioned')`),
    check("nickname_reports_resolved", sql`(${table.status} = 'open') = (${table.resolvedAt} is null)`),
    check("nickname_reports_nickname", sql`length(${table.nickname}) between 3 and 20`),
    // Nobody reports their own nickname.
    check("nickname_reports_not_self", sql`${table.reporterUserId} is null or ${table.reporterUserId} <> ${table.reportedUserId}`),
    // One learner can't flood one report: the same reporter, learner and nickname once.
    uniqueIndex("nickname_reports_once_unique").on(table.reporterUserId, table.reportedUserId, table.nickname),
    index("nickname_reports_queue_idx").on(table.status, table.createdAt),
    // Resolving closes every open report of one learner's nickname at once.
    index("nickname_reports_reported_idx").on(table.reportedUserId, table.nickname),
  ],
);

// Course reports (M28, decision 0078): a learner says a course is spam, copied, harmful, misleading or something else. The
// admin dismisses a course's open reports, or takes the course down, which closes them as actioned.

export const courseReports = sqliteTable(
  "course_reports",
  {
    id: text("id").primaryKey(),
    courseId: text("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    // Set null: the report stays for the admin if the reporter's account is deleted (decision 0036).
    reporterUserId: text("reporter_user_id").references(() => user.id, { onDelete: "set null" }),
    reason: text("reason", { enum: COURSE_REPORT_REASONS }).notNull(),
    note: text("note"),
    status: text("status", { enum: REPORT_STATUSES }).notNull().default("open"),
    resolvedAt: integer("resolved_at"),
    // The admin's user id as plain text, so the row survives that account.
    resolvedBy: text("resolved_by"),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    check("course_reports_reason", sql`${table.reason} in ('spam', 'copied', 'harmful', 'misleading', 'other')`),
    check("course_reports_note", sql`${table.note} is null or (length(${table.note}) <= 500 and length(trim(${table.note})) >= 1)`),
    check("course_reports_other_note", sql`${table.reason} <> 'other' or ${table.note} is not null`),
    check("course_reports_status", sql`${table.status} in ('open', 'dismissed', 'actioned')`),
    check(
      "course_reports_resolved",
      sql`(${table.status} = 'open') = (${table.resolvedAt} is null) and (${table.resolvedAt} is null) = (${table.resolvedBy} is null)`,
    ),
    // One open report per learner and course, also when two sends race.
    uniqueIndex("course_reports_one_open").on(table.courseId, table.reporterUserId).where(sql`status = 'open'`),
    index("course_reports_queue_idx").on(table.status, table.createdAt),
  ],
);
