import { sql } from "drizzle-orm";
import { check, index, integer, primaryKey, sqliteTable, text, unique, uniqueIndex } from "drizzle-orm/sqlite-core";
import { user } from "./auth";
import { courses, questions, sections } from "./courses";

// Final exam tries (data-model.md "exam_tries", "exam_try_questions"; plan M10). A try copies its questions, shuffled
// choices and answer keys at the start, so an author's edit mid-try never changes what it shows or how it is graded.
// Only the exams feature writes here. Instants are UTC milliseconds; every rule (70%, 60 s per question, 30 s grace,
// 3 tries then 24 hours) is in shared/exams.ts, and each try copies the ones it uses.

export const EXAM_TRY_STATUSES = ["open", "passed", "failed"] as const;
export const EXAM_CLOSED_BY = ["submit", "deadline"] as const;

export const examTries = sqliteTable(
  "exam_tries",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    // Restrict: a course with tries is never deleted (only a draft can be, and learners never open drafts).
    courseId: text("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "restrict" }),
    tryNumber: integer("try_number").notNull(),
    status: text("status", { enum: EXAM_TRY_STATUSES }).notNull().default("open"),
    // Copied from the course at the start.
    questionCount: integer("question_count").notNull(),
    // 70, copied at the start so history stays true if the rule ever changes.
    passPercent: integer("pass_percent").notNull(),
    startedAt: integer("started_at").notNull(),
    // started_at + question_count x 60 s. Answers count until deadline_at + 30 s.
    deadlineAt: integer("deadline_at").notNull(),
    // When it closed: the submit time, or the deadline for a try closed by a later read or the sweep.
    closedAt: integer("closed_at"),
    closedBy: text("closed_by", { enum: EXAM_CLOSED_BY }),
    correctCount: integer("correct_count"),
    scorePercent: integer("score_percent"),
    // [{ sectionId, correct, total }], shown after a failed try instead of answers (agreed).
    sectionScoresJson: text("section_scores_json"),
  },
  (table) => [
    check("exam_tries_try_number", sql`${table.tryNumber} >= 1`),
    check("exam_tries_status", sql`${table.status} in ('open', 'passed', 'failed')`),
    check("exam_tries_closed_by", sql`${table.closedBy} is null or ${table.closedBy} in ('submit', 'deadline')`),
    check("exam_tries_question_count", sql`${table.questionCount} between 1 and 100`),
    check("exam_tries_pass_percent", sql`${table.passPercent} between 1 and 100`),
    check("exam_tries_deadline", sql`${table.deadlineAt} > ${table.startedAt}`),
    check("exam_tries_open", sql`(${table.status} = 'open') = (${table.closedAt} is null)`),
    check(
      "exam_tries_closed",
      sql`${table.status} = 'open' or (${table.closedBy} is not null and ${table.correctCount} is not null and ${table.scorePercent} is not null and ${table.sectionScoresJson} is not null)`,
    ),
    check("exam_tries_correct_count", sql`${table.correctCount} is null or ${table.correctCount} between 0 and ${table.questionCount}`),
    // Rounded down, like lesson quizzes, so 69.9% never reads as a pass.
    check("exam_tries_score", sql`${table.scorePercent} is null or ${table.scorePercent} = (${table.correctCount} * 100) / ${table.questionCount}`),
    // A pass is exactly a score at or above the copied pass mark; anything else that is closed is a fail.
    check(
      "exam_tries_passed",
      sql`${table.status} = 'open' or (${table.status} = 'passed') = (${table.correctCount} * 100 >= ${table.questionCount} * ${table.passPercent})`,
    ),
    check("exam_tries_section_scores_json", sql`${table.sectionScoresJson} is null or json_valid(${table.sectionScoresJson})`),
    // Two racing starts can't both become try 4.
    uniqueIndex("exam_tries_number_unique").on(table.userId, table.courseId, table.tryNumber),
    // One open try at a time (agreed). A second start returns the open one.
    uniqueIndex("exam_tries_one_open").on(table.userId, table.courseId).where(sql`${table.status} = 'open'`),
    // No retake after a pass (agreed).
    uniqueIndex("exam_tries_one_pass").on(table.userId, table.courseId).where(sql`${table.status} = 'passed'`),
    // The 5-minute sweep finds expired tries fast.
    index("exam_tries_sweep_idx").on(table.deadlineAt).where(sql`${table.status} = 'open'`),
    // Target of the certificate's three-column key: a certificate's try is this learner's try of this course.
    unique("exam_tries_owner_unique").on(table.id, table.userId, table.courseId),
  ],
);

// The questions fixed at the start of a try (agreed), each a copy: content_json holds the type, the prompt and the
// choices already shuffled; answer_key_json the key. Only exam-keys.repository.ts names the key
// (test/unit/answer-keys.test.ts).
export const examTryQuestions = sqliteTable(
  "exam_try_questions",
  {
    tryId: text("try_id")
      .notNull()
      .references(() => examTries.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    // Restrict: questions are soft-removed, never deleted, once a try copied them.
    questionId: text("question_id")
      .notNull()
      .references(() => questions.id, { onDelete: "restrict" }),
    // Copied from the question, for section scores. Restrict: old tries keep their section scores.
    sectionId: text("section_id")
      .notNull()
      .references(() => sections.id, { onDelete: "restrict" }),
    contentJson: text("content_json").notNull(),
    answerKeyJson: text("answer_key_json").notNull(),
    // The latest saved answer, in the contract's answer shape.
    answerJson: text("answer_json"),
    answeredAt: integer("answered_at"),
    // Set at grading.
    isCorrect: integer("is_correct", { mode: "boolean" }),
  },
  (table) => [
    primaryKey({ columns: [table.tryId, table.position] }),
    unique("exam_try_questions_question_unique").on(table.tryId, table.questionId),
    check("exam_try_questions_position", sql`${table.position} between 1 and 100`),
    check("exam_try_questions_content_json", sql`json_valid(${table.contentJson})`),
    check("exam_try_questions_answer_key_json", sql`json_valid(${table.answerKeyJson})`),
    check("exam_try_questions_answer_json", sql`${table.answerJson} is null or json_valid(${table.answerJson})`),
    check("exam_try_questions_answered", sql`(${table.answerJson} is null) = (${table.answeredAt} is null)`),
    check("exam_try_questions_is_correct", sql`${table.isCorrect} is null or ${table.isCorrect} in (0, 1)`),
    // Stats and the restrict keys look these up.
    index("exam_try_questions_question_idx").on(table.questionId),
    index("exam_try_questions_section_idx").on(table.sectionId),
  ],
);
