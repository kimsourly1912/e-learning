import { sql } from "drizzle-orm";
import { check, foreignKey, index, integer, sqliteTable, text, unique, uniqueIndex } from "drizzle-orm/sqlite-core";

// Course content (data-model.md "Course content"): categories, courses, sections, lessons and questions. Only the
// courses feature writes these tables, and only the author.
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
    publishedAt: integer("published_at"),
    // Also covers the order of the course's sections.
    version: integer("version").notNull().default(1),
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
    index("courses_catalog_idx").on(table.status, table.categoryId),
  ],
);

export const sections = sqliteTable(
  "sections",
  {
    id: text("id").primaryKey(),
    // Cascade: deleting a draft course deletes its sections (only a draft can be deleted).
    courseId: text("course_id")
      .notNull()
      .references(() => courses.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    removedAt: integer("removed_at"),
    // Also covers the order of its lessons.
    version: integer("version").notNull().default(1),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    check("sections_title_length", sql`length(trim(${table.title})) between 1 and 120`),
    check("sections_version", sql`${table.version} >= 1`),
    // Target of the lessons' two-column key: a lesson's section must be in the lesson's course.
    unique("sections_course_id_unique").on(table.courseId, table.id),
    index("sections_course_sort_idx").on(table.courseId, table.sortOrder).where(sql`${table.removedAt} is null`),
  ],
);

export const lessons = sqliteTable(
  "lessons",
  {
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
    removedAt: integer("removed_at"),
    version: integer("version").notNull().default(1),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    // A lesson can only point at a section of its own course. Cascade: deleting a section deletes its lessons.
    foreignKey({
      name: "lessons_section_fk",
      columns: [table.courseId, table.sectionId],
      foreignColumns: [sections.courseId, sections.id],
    }).onDelete("cascade"),
    check("lessons_type", sql`${table.type} in ('video', 'document', 'quiz')`),
    check("lessons_title_length", sql`length(trim(${table.title})) between 1 and 120`),
    check("lessons_duration_seconds", sql`${table.durationSeconds} > 0`),
    check(
      "lessons_video_source",
      sql`${table.videoSource} is null or ${table.videoSource} in ('youtube', 'vimeo', 'stream')`,
    ),
    // Each type carries exactly its own fields.
    check(
      "lessons_video_fields",
      sql`(${table.type} = 'video') = (${table.videoSource} is not null and ${table.videoRef} is not null)`,
    ),
    check("lessons_document_fields", sql`(${table.type} = 'document') = (${table.documentBody} is not null)`),
    check("lessons_document_body_length", sql`${table.documentBody} is null or length(${table.documentBody}) <= 100000`),
    check("lessons_slug_format", slugCheck(table.slug)),
    check("lessons_description_length", sql`length(${table.description}) <= 160`),
    check("lessons_pdf_document_only", sql`${table.pdfKey} is null or ${table.type} = 'document'`),
    check("lessons_version", sql`${table.version} >= 1`),
    // Target of the questions' two-column key.
    unique("lessons_course_id_unique").on(table.courseId, table.id),
    index("lessons_section_sort_idx").on(table.sectionId, table.sortOrder).where(sql`${table.removedAt} is null`),
    index("lessons_course_live_idx").on(table.courseId).where(sql`${table.removedAt} is null`),
  ],
);

export const questions = sqliteTable(
  "questions",
  {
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
    removedAt: integer("removed_at"),
    version: integer("version").notNull().default(1),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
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
    check("questions_pool", sql`${table.pool} in ('lesson', 'exam')`),
    // Each kind points at exactly its own parent.
    check(
      "questions_pool_parent",
      sql`(${table.pool} = 'lesson' and ${table.lessonId} is not null and ${table.sectionId} is null) or (${table.pool} = 'exam' and ${table.lessonId} is null and ${table.sectionId} is not null)`,
    ),
    check(
      "questions_type",
      sql`${table.type} in ('single', 'multi', 'true_false', 'fill_blank', 'matching', 'ordering')`,
    ),
    check("questions_prompt_length", sql`length(trim(${table.prompt})) between 1 and 1000`),
    check("questions_content_json", sql`json_valid(${table.contentJson})`),
    check("questions_answer_key_json", sql`json_valid(${table.answerKeyJson})`),
    check("questions_exam_no_explanation", sql`${table.explanation} is null or ${table.pool} = 'lesson'`),
    check("questions_version", sql`${table.version} >= 1`),
    index("questions_lesson_idx").on(table.lessonId, table.sortOrder).where(sql`${table.removedAt} is null`),
    index("questions_exam_pool_idx")
      .on(table.courseId, table.sectionId)
      .where(sql`${table.pool} = 'exam' and ${table.removedAt} is null`),
  ],
);
