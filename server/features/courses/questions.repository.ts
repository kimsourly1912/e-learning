import { and, asc, eq, getTableName, inArray, isNull, ne, or, sql } from "drizzle-orm";
import type { AnyColumn, SQL, Table } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { courses, lessons, questions, sections } from "#server/db/schema/courses";
import type { Db } from "#server/utils/db";

// Reads run; writes return statements for runBatch. AUTHOR ONLY: this is the one repository allowed to select
// answer_key_json (test/unit/answer-keys.test.ts). Learner reads of questions (M9 quizzes, M10 exam tries) go in
// their own repository, which selects content_json and never the answer key.
// Writes to a question only touch live ones (removed_at null).

export type QuestionRow = typeof questions.$inferSelect;

// Aliases, so the pool count can sit inside a statement on questions or sections without its own tables
// shadowing the outer row. Inside sql`` an alias renders as its name only, so `fromAs` writes the FROM item.
const poolQuestion = alias(questions, "pool_question");
const poolSection = alias(sections, "pool_section");
const quizQuestion = alias(questions, "quiz_question");

function fromAs(table: Table, name: string) {
  return sql`${sql.identifier(getTableName(table))} ${sql.identifier(name)}`;
}

interface PoolCountOptions {
  /** The course: an id, or a column of the outer statement. */
  courseId: string | AnyColumn;
  /** Leave one section's questions out (the section being removed). */
  excludeSectionId?: AnyColumn;
  /** Leave one question out (the question being removed). */
  excludeQuestionId?: AnyColumn;
}

/** SQL for the number of live exam pool questions of a course, counting only questions in live sections. */
function livePoolCountSql(options: PoolCountOptions): SQL {
  const { courseId, excludeSectionId, excludeQuestionId } = options;
  const conditions = [
    eq(poolQuestion.courseId, courseId),
    eq(poolQuestion.pool, "exam"),
    isNull(poolQuestion.removedAt),
    isNull(poolSection.removedAt),
    excludeSectionId ? ne(poolQuestion.sectionId, excludeSectionId) : undefined,
    excludeQuestionId ? ne(poolQuestion.id, excludeQuestionId) : undefined,
  ];
  return sql`(select count(*) from ${fromAs(questions, "pool_question")} inner join ${fromAs(sections, "pool_section")} on ${poolSection.id} = ${poolQuestion.sectionId} where ${and(...conditions)})`;
}

/**
 * SQL that is true while the course stays publishable after a change: it is a draft, its exam is off (M21), or its
 * live exam pool (minus what is being removed) still holds at least 2 x questions per try (spec "Final exam";
 * examPoolMinimum in shared/questions.ts). Used inside the where of a remove, so a remove that races another one, or
 * an exam-on switch, can't break a published course's exam (decision 0012).
 */
export function examPoolStaysValidSql(options: PoolCountOptions & { courseId: AnyColumn }): SQL {
  return sql`exists (select 1 from ${courses} where ${courses.id} = ${options.courseId} and (${courses.status} = 'draft' or ${courses.examEnabled} = 0 or ${livePoolCountSql(options)} >= 2 * ${courses.examQuestionsPerTry}))`;
}

/**
 * SQL that is true while the course in the outer statement (on courses) can be published: a category, at least one
 * live lesson, no live quiz lesson without a live question, and, with the exam on, a big enough exam pool (spec,
 * plan M5, M21). `questionsPerTry` is the course's own column, or a new value being saved.
 */
export function coursePublishableSql(options: { questionsPerTry: number | AnyColumn }): SQL {
  const { questionsPerTry } = options;
  return sql`(${courses.categoryId} is not null
    and exists (select 1 from ${lessons} where ${lessons.courseId} = ${courses.id} and ${lessons.removedAt} is null)
    and not exists (
      select 1 from ${lessons} where ${lessons.courseId} = ${courses.id} and ${lessons.type} = 'quiz' and ${lessons.removedAt} is null
      and not exists (select 1 from ${fromAs(questions, "quiz_question")} where ${quizQuestion.lessonId} = ${lessons.id} and ${quizQuestion.removedAt} is null)
    )
    and (${courses.examEnabled} = 0 or ${examPoolBigEnoughSql({ questionsPerTry })}))`;
}

/** SQL that is true while the course in the outer statement (on courses) has a pool of at least 2 x questionsPerTry. */
export function examPoolBigEnoughSql(options: { questionsPerTry: number | AnyColumn }): SQL {
  return sql`${livePoolCountSql({ courseId: courses.id })} >= 2 * ${options.questionsPerTry}`;
}

export function findQuestion(options: { db: Db; id: string }) {
  const { db, id } = options;
  return db.select().from(questions).where(eq(questions.id, id)).get();
}

/** A lesson quiz's live questions in order. */
export function listLiveQuestionsOfLesson(options: { db: Db; lessonId: string }) {
  const { db, lessonId } = options;
  return db
    .select()
    .from(questions)
    .where(and(eq(questions.lessonId, lessonId), isNull(questions.removedAt)))
    .orderBy(asc(questions.sortOrder), asc(questions.id))
    .all();
}

/** The course's live exam pool questions in live sections, oldest first inside each section. */
export function listLiveExamPool(options: { db: Db; courseId: string }) {
  const { db, courseId } = options;
  return db
    .select({ question: questions })
    .from(questions)
    .innerJoin(sections, eq(sections.id, questions.sectionId))
    .where(and(eq(questions.courseId, courseId), eq(questions.pool, "exam"), isNull(questions.removedAt), isNull(sections.removedAt)))
    .orderBy(asc(questions.sortOrder), asc(questions.id))
    .all()
    .then((rows) => rows.map((row) => row.question));
}

/** Live question counts per live quiz lesson of the course (lessons with none are left out). */
export function countLiveQuestionsByLesson(options: { db: Db; courseId: string }) {
  const { db, courseId } = options;
  return db
    .select({ lessonId: questions.lessonId, count: sql<number>`count(*)` })
    .from(questions)
    .where(and(eq(questions.courseId, courseId), eq(questions.pool, "lesson"), isNull(questions.removedAt)))
    .groupBy(questions.lessonId)
    .all();
}

/** Live exam pool questions of the course, in live sections; optionally only one section's. */
export async function countLiveExamPool(options: { db: Db; courseId: string; sectionId?: string }) {
  const { db, courseId, sectionId } = options;
  const row = await db
    .select({ count: sql<number>`count(*)` })
    .from(questions)
    .innerJoin(sections, eq(sections.id, questions.sectionId))
    .where(
      and(
        eq(questions.courseId, courseId),
        eq(questions.pool, "exam"),
        isNull(questions.removedAt),
        isNull(sections.removedAt),
        sectionId === undefined ? undefined : eq(questions.sectionId, sectionId),
      ),
    )
    .get();
  return row?.count ?? 0;
}

function nextSortOrder(parent: { lessonId: string } | { sectionId: string }) {
  const where = "lessonId" in parent ? sql`${questions.lessonId} = ${parent.lessonId}` : sql`${questions.sectionId} = ${parent.sectionId}`;
  return sql<number>`(select coalesce(max(${questions.sortOrder}) + 1, 0) from ${questions} where ${where})`;
}

export interface QuestionFields {
  type: QuestionRow["type"];
  prompt: string;
  explanation: string | null;
  contentJson: string;
  answerKeyJson: string;
}

export interface InsertQuestionOptions {
  db: Db;
  id: string;
  courseId: string;
  /** A lesson quiz question, or an exam pool question of a section. */
  parent: { lessonId: string } | { sectionId: string };
  fields: QuestionFields;
  now: number;
}

/** Adds the question at the end of its lesson quiz or section. The two-column keys refuse another course's parent. */
export function insertQuestionStatement(options: InsertQuestionOptions) {
  const { db, id, courseId, parent, fields, now } = options;
  const owner = "lessonId" in parent
    ? { pool: "lesson" as const, lessonId: parent.lessonId, sectionId: null }
    : { pool: "exam" as const, lessonId: null, sectionId: parent.sectionId };
  return db.insert(questions).values({
    id,
    courseId,
    ...owner,
    ...fields,
    sortOrder: nextSortOrder(parent),
    createdAt: now,
    updatedAt: now,
  });
}

export interface UpdateQuestionOptions {
  db: Db;
  id: string;
  expectedVersion: number;
  fields: QuestionFields;
  /** Exam questions only: the section it tests (of the same course; the two-column key checks). */
  sectionId?: string;
  now: number;
}

/** Changes one live question only if the version still matches. */
export function updateQuestionStatement(options: UpdateQuestionOptions) {
  const { db, id, expectedVersion, fields, sectionId, now } = options;
  return db
    .update(questions)
    .set({ ...fields, ...(sectionId === undefined ? {} : { sectionId }), version: expectedVersion + 1, updatedAt: now })
    .where(and(eq(questions.id, id), eq(questions.version, expectedVersion), isNull(questions.removedAt)));
}

export interface SetQuestionOrderOptions {
  db: Db;
  id: string;
  lessonId: string;
  sortOrder: number;
}

export function setQuestionOrderStatement(options: SetQuestionOrderOptions) {
  const { db, id, lessonId, sortOrder } = options;
  return db
    .update(questions)
    .set({ sortOrder })
    .where(and(eq(questions.id, id), eq(questions.lessonId, lessonId), isNull(questions.removedAt)));
}

export interface QuestionVersionOptions {
  db: Db;
  id: string;
  expectedVersion: number;
}

/** Leaves the row alone if it is an exam question whose removal would shrink a published course's pool too far. */
function removableWhere(options: QuestionVersionOptions) {
  const { id, expectedVersion } = options;
  return and(
    eq(questions.id, id),
    eq(questions.version, expectedVersion),
    isNull(questions.removedAt),
    or(ne(questions.pool, "exam"), examPoolStaysValidSql({ courseId: questions.courseId, excludeQuestionId: questions.id })),
  );
}

/** Hard delete. Exam tries that copied the question (M10) restrict it. */
export function deleteQuestionStatement(options: QuestionVersionOptions) {
  return options.db.delete(questions).where(removableWhere(options));
}

export function softRemoveQuestionStatement(options: QuestionVersionOptions & { now: number }) {
  const { db, expectedVersion, now } = options;
  return db
    .update(questions)
    .set({ removedAt: now, version: expectedVersion + 1, updatedAt: now })
    .where(removableWhere(options));
}

const bumpRemoved = (now: number) => ({ removedAt: now, version: sql`${questions.version} + 1`, updatedAt: now });

/** Removes a lesson's live quiz questions, with the lesson's own soft remove. */
export function softRemoveQuestionsOfLessonStatement(options: { db: Db; lessonId: string; now: number }) {
  const { db, lessonId, now } = options;
  return db
    .update(questions)
    .set(bumpRemoved(now))
    .where(and(eq(questions.lessonId, lessonId), isNull(questions.removedAt)));
}

/** Removes a section's live exam questions and the quiz questions of its lessons, with the section's soft remove. */
export function softRemoveQuestionsOfSectionStatement(options: { db: Db; sectionId: string; now: number }) {
  const { db, sectionId, now } = options;
  const lessonIds = db.select({ id: lessons.id }).from(lessons).where(eq(lessons.sectionId, sectionId));
  return db
    .update(questions)
    .set(bumpRemoved(now))
    .where(and(isNull(questions.removedAt), or(eq(questions.sectionId, sectionId), inArray(questions.lessonId, lessonIds))));
}

/**
 * Hard delete of every question of a course, removed ones too (a draft replaced from a course file, M22). Exam tries
 * that copied a question restrict it.
 */
export function deleteQuestionsOfCourseStatement(options: { db: Db; courseId: string }) {
  const { db, courseId } = options;
  return db.delete(questions).where(eq(questions.courseId, courseId));
}
