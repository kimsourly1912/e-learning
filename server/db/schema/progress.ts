import { sql } from "drizzle-orm";
import { check, foreignKey, index, integer, primaryKey, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { user } from "./auth";
import { courses, lessons } from "./courses";

// Learner progress (data-model.md "Learning: progress, quizzes and exam tries"). One row per started course and one
// per touched lesson. Percent done is never stored: it is worked out on read from these rows and the live lessons.
// Only the progress feature writes here.

export const COMPLETED_VIA = ["video", "document", "quiz", "carryover"] as const;

export const courseProgress = sqliteTable(
  "course_progress",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    // Restrict: a course a learner started is never deleted (only a draft can be, and learners never open drafts).
    courseId: text("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "restrict" }),
    startedAt: integer("started_at").notNull(),
    // "Continue where you left off". Only a pointer: a deleted lesson clears it.
    lastLessonId: text("last_lesson_id").references(() => lessons.id, { onDelete: "set null" }),
    lastActivityAt: integer("last_activity_at").notNull(),
    // Set with the passed exam and the certificate (M10).
    completedAt: integer("completed_at"),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.courseId] }),
    index("course_progress_mine_idx").on(table.userId, sql`${table.lastActivityAt} desc`),
    index("course_progress_course_idx").on(table.courseId),
  ],
);

export const lessonProgress = sqliteTable(
  "lesson_progress",
  {
    userId: text("user_id").notNull(),
    courseId: text("course_id").notNull(),
    lessonId: text("lesson_id").notNull(),
    // Highest position the server has credited.
    videoPositionSeconds: integer("video_position_seconds").notNull().default(0),
    // Time of the last accepted heartbeat.
    lastBeatAt: integer("last_beat_at"),
    completedAt: integer("completed_at"),
    completedVia: text("completed_via", { enum: COMPLETED_VIA }),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.lessonId] }),
    // No lesson progress without a started course; a user delete cascades through course_progress.
    foreignKey({
      name: "lesson_progress_course_fk",
      columns: [table.userId, table.courseId],
      foreignColumns: [courseProgress.userId, courseProgress.courseId],
    }).onDelete("cascade"),
    // The lesson belongs to that course. Restrict: a lesson with learner progress is soft-removed, not deleted.
    foreignKey({
      name: "lesson_progress_lesson_fk",
      columns: [table.courseId, table.lessonId],
      foreignColumns: [lessons.courseId, lessons.id],
    }).onDelete("restrict"),
    check("lesson_progress_position", sql`${table.videoPositionSeconds} >= 0`),
    check(
      "lesson_progress_completed_via",
      sql`${table.completedVia} is null or ${table.completedVia} in ('video', 'document', 'quiz', 'carryover')`,
    ),
    check("lesson_progress_completed", sql`(${table.completedAt} is null) = (${table.completedVia} is null)`),
    index("lesson_progress_course_idx").on(table.userId, table.courseId),
    index("lesson_progress_done_idx").on(table.lessonId).where(sql`${table.completedAt} is not null`),
  ],
);
