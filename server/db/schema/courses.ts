import { sql } from "drizzle-orm";
import { check, foreignKey, index, integer, sqliteTable, text, unique, uniqueIndex } from "drizzle-orm/sqlite-core";
import type { SQLiteColumn } from "drizzle-orm/sqlite-core";
import { user } from "./auth";

// Course content (data-model.md "Course content"): categories, courses, sections, lessons and questions. Only the
// courses feature writes these tables: the course's owner, and the admin for categories (decision 0067).
//
// Deletes: a draft course takes its sections, lessons and questions with it (cascade). Learner tables added later
// (progress, tries, certificates) point at these rows with `restrict`, so once a learner used a lesson the
// service sets removed_at instead (decision 0016).

export const COURSE_STATUSES = ["draft", "published", "unpublished"] as const;
export const ACCESS_TYPES = ["free", "paid"] as const;
export const LESSON_TYPES = ["video", "document", "quiz"] as const;
export const VIDEO_SOURCES = ["youtube", "vimeo", "stream"] as const;
export const QUESTION_POOLS = ["lesson", "exam"] as const;
export const QUESTION_TYPES = ["single", "multi", "true_false", "fill_blank", "matching", "ordering"] as const;

/** Slugs in URLs: lower-case letters, digits and single hyphens inside, 1 to 80 characters. */
const slugCheck = (column: unknown) =>
  sql`length(${column}) between 1 and 80 and ${column} not glob '*[^a-z0-9-]*' and ${column} not like '-%' and ${column} not like '%-' and ${column} not like '%--%'`;

export const categories = sqliteTable(
  "categories",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    version: integer("version").notNull().default(1),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    check("categories_name_length", sql`length(trim(${table.name})) between 1 and 60`),
    check("categories_slug_format", slugCheck(table.slug)),
    check("categories_version", sql`${table.version} >= 1`),
    uniqueIndex("categories_name_unique").on(sql`lower(${table.name})`),
    uniqueIndex("categories_slug_unique").on(table.slug),
  ],
);

export const courses = sqliteTable(
  "courses",
  {
    id: text("id").primaryKey(),
    // Hidden: written from the title on create and every title change (hiddenSlugFromTitle). Not unique, never shown;
    // addresses use the id (decision 0054). Kept because the slug CHECK names it (dropping it rebuilds the table).
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    summary: text("summary").notNull().default(""),
    description: text("description").notNull().default(""),
    // R2 key of the cover image (covers/<courseId>/<id>.<ext>). Null shows a placeholder.
    coverKey: text("cover_key"),
    // Null only while a draft (table check below). Restrict: a used category can't be deleted.
    categoryId: text("category_id").references(() => categories.id, { onDelete: "restrict" }),
    // 'paid' is allowed here so paid courses need no table rebuild later; the service never sets it in v1.
    accessType: text("access_type", { enum: ACCESS_TYPES }).notNull().default("free"),
    status: text("status", { enum: COURSE_STATUSES }).notNull().default("draft"),
    examQuestionsPerTry: integer("exam_questions_per_try").notNull().default(20),
    // The exam switch (M21, decision 0057): 1 = the certificate needs a passed final exam, 0 = it comes from finishing
    // every visible lesson (certificate.claim). New courses start with it off.
    examEnabled: integer("exam_enabled", { mode: "boolean" }).notNull().default(false),
    // The author who made the course (M27, decision 0067): from the session, never from input, never changed. The column
    // is nullable in the database; two triggers in migration 0020 refuse a null, so code may treat it as always set.
    ownerId: text("owner_id")
      .notNull()
      .references(() => user.id, { onDelete: "restrict" }),
    publishedAt: integer("published_at"),
    // Moves on with every change to the course. In a draft that includes its sections, lessons and questions (triggers,
    // migration 0022, decision 0072), so a stale course file can't delete an edit. Once the course has left draft its
    // content changes only by publishing an update, which moves the version itself. Also covers the section order.
    version: integer("version").notNull().default(1),
    // The version right after the last course file was saved here. Null: no file ever was (decision 0072).
    fileVersion: integer("file_version"),
    // The admin took the course down (M28, decision 0068): nobody but its owner can open it, and it can't be published. All
    // three are set together; restoring clears them. status stays what it was.
    takenDownAt: integer("taken_down_at"),
    takedownReason: text("takedown_reason"),
    takenDownBy: text("taken_down_by"),
    // The owner put the course away (decision 0086): out of their normal list and read-only until restored. Not a status,
    // which would need a table rebuild. Triggers in migration 0026 refuse every content write while it is set, and
    // 'published' together with it, so an archived course is always a draft or unpublished.
    archivedAt: integer("archived_at"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    check("courses_title_length", sql`length(trim(${table.title})) between 1 and 120`),
    check("courses_slug_format", slugCheck(table.slug)),
    check("courses_access_type", sql`${table.accessType} in ('free', 'paid')`),
    check("courses_status", sql`${table.status} in ('draft', 'published', 'unpublished')`),
    check("courses_exam_questions_per_try", sql`${table.examQuestionsPerTry} >= 10`),
    check("courses_exam_enabled", sql`${table.examEnabled} in (0, 1)`),
    check(
      "courses_published_has_category",
      sql`${table.status} = 'draft' or (${table.categoryId} is not null and ${table.publishedAt} is not null)`,
    ),
    check("courses_version", sql`${table.version} >= 1`),
    check(
      "courses_takedown",
      sql`(${table.takenDownAt} is null and ${table.takedownReason} is null and ${table.takenDownBy} is null) or (${table.takenDownAt} is not null and ${table.takedownReason} is not null and ${table.takenDownBy} is not null and length(trim(${table.takedownReason})) between 1 and 500)`,
    ),
    index("courses_catalog_idx").on(table.status, table.categoryId),
    index("courses_owner_idx").on(table.ownerId, table.status),
  ],
);

// Columns and checks shared by the live content tables and the update tables of M23 (decision 0059), so the two can't
// drift: an update row is a live row without removed_at. Constraint names are global in SQLite, so each table passes
// its own prefix ("sections", "update_sections").

function sectionColumns() {
  return {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    // Also covers the order of its lessons.
    version: integer("version").notNull().default(1),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  };
}

type SectionColumns = ReturnType<typeof sectionColumns>;

interface SectionChecksOptions {
  prefix: string;
  table: { [K in keyof SectionColumns]: SQLiteColumn };
}

function sectionChecks(options: SectionChecksOptions) {
  const { prefix, table } = options;
  return [
    check(`${prefix}_title_length`, sql`length(trim(${table.title})) between 1 and 120`),
    check(`${prefix}_version`, sql`${table.version} >= 1`),
  ];
}

function lessonColumns() {
  return {
    id: text("id").primaryKey(),
    // Copied from the section, for fast "lessons of this course" reads. The two-column key keeps it true.
    courseId: text("course_id").notNull(),
    sectionId: text("section_id").notNull(),
    // Never changes after creation.
    type: text("type", { enum: LESSON_TYPES }).notNull(),
    title: text("title").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    // Video: its real length. Other types: estimated time.
    durationSeconds: integer("duration_seconds").notNull(),
    videoSource: text("video_source", { enum: VIDEO_SOURCES }),
    videoRef: text("video_ref"),
    // Hidden, like courses.slug: written from the title, not unique, never shown (decision 0054).
    slug: text("slug").notNull(),
    // The old column slug_locked_at is gone: migration 0016 dropped it (decision 0054).
    // Search snippet, up to 160 characters. Empty means the first paragraph is used.
    description: text("description").notNull().default(""),
    // Markdown (Comark syntax), checked against the allowlist on every save (markdown.rules.ts, decision 0046).
    documentBody: text("document_body"),
    // R2 key of the optional PDF (lesson-pdfs/<lessonId>/<id>.pdf). Private: served by the Worker after a check.
    pdfKey: text("pdf_key"),
    version: integer("version").notNull().default(1),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  };
}

type LessonColumns = ReturnType<typeof lessonColumns>;

interface LessonChecksOptions {
  prefix: string;
  table: { [K in keyof LessonColumns]: SQLiteColumn };
}

function lessonChecks(options: LessonChecksOptions) {
  const { prefix, table } = options;
  return [
    check(`${prefix}_type`, sql`${table.type} in ('video', 'document', 'quiz')`),
    check(`${prefix}_title_length`, sql`length(trim(${table.title})) between 1 and 120`),
    check(`${prefix}_duration_seconds`, sql`${table.durationSeconds} > 0`),
    check(
      `${prefix}_video_source`,
      sql`${table.videoSource} is null or ${table.videoSource} in ('youtube', 'vimeo', 'stream')`,
    ),
    // Each type carries exactly its own fields.
    check(
      `${prefix}_video_fields`,
      sql`(${table.type} = 'video') = (${table.videoSource} is not null and ${table.videoRef} is not null)`,
    ),
    check(`${prefix}_document_fields`, sql`(${table.type} = 'document') = (${table.documentBody} is not null)`),
    check(`${prefix}_document_body_length`, sql`${table.documentBody} is null or length(${table.documentBody}) <= 100000`),
    check(`${prefix}_slug_format`, slugCheck(table.slug)),
    check(`${prefix}_description_length`, sql`length(${table.description}) <= 160`),
    check(`${prefix}_pdf_document_only`, sql`${table.pdfKey} is null or ${table.type} = 'document'`),
    check(`${prefix}_version`, sql`${table.version} >= 1`),
  ];
}

function questionColumns() {
  return {
    id: text("id").primaryKey(),
    courseId: text("course_id").notNull(),
    // 'lesson': a lesson quiz question (lesson_id set). 'exam': an exam pool question (section_id set).
    pool: text("pool", { enum: QUESTION_POOLS }).notNull(),
    lessonId: text("lesson_id"),
    // The section an exam question tests, for section scores after a failed try.
    sectionId: text("section_id"),
    type: text("type", { enum: QUESTION_TYPES }).notNull(),
    prompt: text("prompt").notNull(),
    // Choices, items and pairs: everything safe to send to a learner. Order of matching and ordering items is
    // shuffled when saved, so it says nothing about the answer.
    contentJson: text("content_json").notNull(),
    // Correct answers. Only the author's repository (questions.repository.ts) may select it
    // (test/unit/answer-keys.test.ts).
    answerKeyJson: text("answer_key_json").notNull(),
    // Shown after a lesson quiz try. Always null for exam questions.
    explanation: text("explanation"),
    // Order inside a lesson quiz.
    sortOrder: integer("sort_order").notNull().default(0),
    version: integer("version").notNull().default(1),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  };
}

type QuestionColumns = ReturnType<typeof questionColumns>;

interface QuestionChecksOptions {
  prefix: string;
  table: { [K in keyof QuestionColumns]: SQLiteColumn };
}

function questionChecks(options: QuestionChecksOptions) {
  const { prefix, table } = options;
  return [
    check(`${prefix}_pool`, sql`${table.pool} in ('lesson', 'exam')`),
    // Each kind points at exactly its own parent.
    check(
      `${prefix}_pool_parent`,
      sql`(${table.pool} = 'lesson' and ${table.lessonId} is not null and ${table.sectionId} is null) or (${table.pool} = 'exam' and ${table.lessonId} is null and ${table.sectionId} is not null)`,
    ),
    check(
      `${prefix}_type`,
      sql`${table.type} in ('single', 'multi', 'true_false', 'fill_blank', 'matching', 'ordering')`,
    ),
    check(`${prefix}_prompt_length`, sql`length(trim(${table.prompt})) between 1 and 1000`),
    check(`${prefix}_content_json`, sql`json_valid(${table.contentJson})`),
    check(`${prefix}_answer_key_json`, sql`json_valid(${table.answerKeyJson})`),
    check(`${prefix}_exam_no_explanation`, sql`${table.explanation} is null or ${table.pool} = 'lesson'`),
    check(`${prefix}_version`, sql`${table.version} >= 1`),
  ];
}

export const sections = sqliteTable(
  "sections",
  {
    ...sectionColumns(),
    // Cascade: deleting a draft course deletes its sections.
    courseId: text("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    removedAt: integer("removed_at"),
  },
  (table) => [
    ...sectionChecks({ prefix: "sections", table }),
    // Target of the lessons' two-column key: a lesson's section must be in the lesson's course.
    unique("sections_course_id_unique").on(table.courseId, table.id),
    index("sections_course_sort_idx").on(table.courseId, table.sortOrder).where(sql`${table.removedAt} is null`),
  ],
);

export const lessons = sqliteTable(
  "lessons",
  {
    ...lessonColumns(),
    removedAt: integer("removed_at"),
  },
  (table) => [
    // A lesson can only point at a section of its own course. Cascade: deleting a section deletes its lessons.
    foreignKey({
      name: "lessons_section_fk",
      columns: [table.courseId, table.sectionId],
      foreignColumns: [sections.courseId, sections.id],
    }).onDelete("cascade"),
    ...lessonChecks({ prefix: "lessons", table }),
    // Target of the questions' two-column key.
    unique("lessons_course_id_unique").on(table.courseId, table.id),
    index("lessons_section_sort_idx").on(table.sectionId, table.sortOrder).where(sql`${table.removedAt} is null`),
    index("lessons_course_live_idx").on(table.courseId).where(sql`${table.removedAt} is null`),
  ],
);

export const questions = sqliteTable(
  "questions",
  {
    ...questionColumns(),
    removedAt: integer("removed_at"),
  },
  (table) => [
    // A question can only point at a lesson or section of its own course. Cascade: deleting the lesson or section
    // (only while no learner used it) deletes its questions. A null column turns its key off (SQLite).
    foreignKey({
      name: "questions_lesson_fk",
      columns: [table.courseId, table.lessonId],
      foreignColumns: [lessons.courseId, lessons.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "questions_section_fk",
      columns: [table.courseId, table.sectionId],
      foreignColumns: [sections.courseId, sections.id],
    }).onDelete("cascade"),
    ...questionChecks({ prefix: "questions", table }),
    index("questions_lesson_idx").on(table.lessonId, table.sortOrder).where(sql`${table.removedAt} is null`),
    index("questions_exam_pool_idx")
      .on(table.courseId, table.sectionId)
      .where(sql`${table.pool} = 'exam' and ${table.removedAt} is null`),
  ],
);

// Private course updates (M23, decision 0059). A course that has left draft has at most one open update: its own copy
// of the course details and of its live sections, lessons and questions, with the same ids (new rows get their final
// id when made). Learners read the live tables only. Publishing applies the update to the live tables in one batch and
// deletes it; discarding deletes it. Triggers (migration 0019) bump course_updates.version on every change to an
// update_* row, and refuse a live content write while the course has an open update (applying = 0).

export const courseUpdates = sqliteTable(
  "course_updates",
  {
    // One update per course. Cascade: deleting a course takes it along.
    courseId: text("course_id")
      .primaryKey()
      .references(() => courses.id, { onDelete: "cascade" }),
    // Names the update for files that only it uses (render trees under lesson-documents/updates/<id>/).
    id: text("id").notNull(),
    // The live course version when the update started; publish needs the live course to be still at it.
    baseVersion: integer("base_version").notNull(),
    // Starts above the live version. Moves on with every change to the update (triggers on the update_* tables, and
    // details saves).
    version: integer("version").notNull().default(1),
    // The version right after the last course file was saved into this update. Null: a person started it and no file was
    // saved since (decision 0072).
    fileVersion: integer("file_version"),
    // 1 only inside the publish batch, which lets the live guard triggers through.
    applying: integer("applying").notNull().default(0),
    title: text("title").notNull(),
    summary: text("summary").notNull().default(""),
    description: text("description").notNull().default(""),
    coverKey: text("cover_key"),
    // A course that left draft keeps a category (the check below; the live course has one).
    categoryId: text("category_id").references(() => categories.id, { onDelete: "restrict" }),
    examEnabled: integer("exam_enabled", { mode: "boolean" }).notNull().default(false),
    examQuestionsPerTry: integer("exam_questions_per_try").notNull().default(20),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    check("course_updates_title_length", sql`length(trim(${table.title})) between 1 and 120`),
    check("course_updates_exam_questions_per_try", sql`${table.examQuestionsPerTry} >= 10`),
    check("course_updates_exam_enabled", sql`${table.examEnabled} in (0, 1)`),
    check("course_updates_applying", sql`${table.applying} in (0, 1)`),
    // The live check (status = 'draft' or a category): an update is never of a draft.
    check("course_updates_has_category", sql`${table.categoryId} is not null`),
    check("course_updates_version", sql`${table.version} >= 1`),
    uniqueIndex("course_updates_id_unique").on(table.id),
  ],
);

export const updateSections = sqliteTable(
  "update_sections",
  {
    ...sectionColumns(),
    // Cascade: discarding or publishing the update deletes its rows.
    courseId: text("course_id")
      .notNull()
      .references(() => courseUpdates.courseId, { onDelete: "cascade" }),
  },
  (table) => [
    ...sectionChecks({ prefix: "update_sections", table }),
    unique("update_sections_course_id_unique").on(table.courseId, table.id),
    index("update_sections_course_sort_idx").on(table.courseId, table.sortOrder),
  ],
);

export const updateLessons = sqliteTable(
  "update_lessons",
  lessonColumns(),
  (table) => [
    foreignKey({
      name: "update_lessons_section_fk",
      columns: [table.courseId, table.sectionId],
      foreignColumns: [updateSections.courseId, updateSections.id],
    }).onDelete("cascade"),
    ...lessonChecks({ prefix: "update_lessons", table }),
    unique("update_lessons_course_id_unique").on(table.courseId, table.id),
    index("update_lessons_section_sort_idx").on(table.sectionId, table.sortOrder),
    index("update_lessons_course_idx").on(table.courseId),
  ],
);

export const updateQuestions = sqliteTable(
  "update_questions",
  questionColumns(),
  (table) => [
    foreignKey({
      name: "update_questions_lesson_fk",
      columns: [table.courseId, table.lessonId],
      foreignColumns: [updateLessons.courseId, updateLessons.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "update_questions_section_fk",
      columns: [table.courseId, table.sectionId],
      foreignColumns: [updateSections.courseId, updateSections.id],
    }).onDelete("cascade"),
    ...questionChecks({ prefix: "update_questions", table }),
    index("update_questions_lesson_idx").on(table.lessonId, table.sortOrder),
    index("update_questions_exam_pool_idx").on(table.courseId, table.sectionId).where(sql`${table.pool} = 'exam'`),
  ],
);
