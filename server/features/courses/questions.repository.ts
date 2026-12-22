import { and, asc, eq, getTableName, inArray, ne, or, sql } from "drizzle-orm";
import type { AnyColumn, SQL, Table } from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import { courses, courseUpdates } from "#server/db/schema/courses";
import type { questions } from "#server/db/schema/courses";
import type { Db } from "#server/utils/db";
import { LIVE_CONTENT, UPDATE_CONTENT, lessonIsLive, questionIsLive, questionRemovedAt, sectionIsLive } from "./content-target";
import type { ContentTarget } from "./content-target";

// Reads run; writes return statements for runBatch. AUTHOR ONLY: this is the one repository allowed to select
// answer_key_json (test/unit/answer-keys.test.ts). Learner reads of questions (M9 quizzes, M10 exam tries) go in
// their own repository, which selects content_json and never the answer key.
// Every function takes the content target (live or a course's update, decision 0059). Writes to a live question only
// touch live ones (removed_at null); update rows are never removed.

/** A question row; an update row reads with removedAt null. */
export type QuestionRow = typeof questions.$inferSelect;

interface FromAsOptions {
  table: Table;
  name: string;
}

function fromAs(options: FromAsOptions) {
  const { table, name } = options;
  return sql`${sql.identifier(getTableName(table))} ${sql.identifier(name)}`;
}

// Aliases, so the pool count can sit inside a statement on questions or sections without its own tables shadowing
// the outer row. Inside sql`` an alias renders as its name only, so `fromAs` writes the FROM item.
function aliasesOf(target: ContentTarget) {
  return {
    poolQuestion: alias(target.questions, "pool_question"),
    poolSection: alias(target.sections, "pool_section"),
    quizQuestion: alias(target.questions, "quiz_question"),
  };
}

interface PoolCountOptions {
  /** Live content, or an update's (where every row counts: update rows are never removed). */
  target: ContentTarget;
  /** The course: an id, or a column of the outer statement. */
  courseId: string | AnyColumn;
  /** Leave one section's questions out (the section being removed). */
  excludeSectionId?: AnyColumn;
  /** Leave one question out (the question being removed). */
  excludeQuestionId?: AnyColumn;
}

/** SQL for the number of live exam pool questions of a course, counting only questions in live sections. */
function poolCountSql(options: PoolCountOptions): SQL {
  const { target, courseId, excludeSectionId, excludeQuestionId } = options;
  const { poolQuestion, poolSection } = aliasesOf(target);
  const live = target.kind === "live"
    ? sql`${sql.identifier("pool_question")}.${sql.identifier("removed_at")} is null and ${sql.identifier("pool_section")}.${sql.identifier("removed_at")} is null`
    : undefined;
  const conditions = [
    eq(poolQuestion.courseId, courseId),
    eq(poolQuestion.pool, "exam"),
    live,
    excludeSectionId ? ne(poolQuestion.sectionId, excludeSectionId) : undefined,
    excludeQuestionId ? ne(poolQuestion.id, excludeQuestionId) : undefined,
  ];
  return sql`(select count(*) from ${fromAs({ table: target.questions, name: "pool_question" })} inner join ${fromAs({
    table: target.sections,
    name: "pool_section",
  })} on ${poolSection.id} = ${poolQuestion.sectionId} where ${and(...conditions)})`;
}

/**
 * SQL that is true while the course stays publishable after a change: it is a draft, its exam is off (M21), or its
 * live exam pool (minus what is being removed) still holds at least 2 x questions per try (spec "Final exam";
 * examPoolMinimum in shared/questions.ts). Used inside the where of a live remove, so a remove that races another one,
 * or an exam-on switch, can't break a published course's exam (decision 0012).
 */
export function examPoolStaysValidSql(options: Omit<PoolCountOptions, "target"> & { courseId: AnyColumn }): SQL {
  const count = poolCountSql({ ...options, target: LIVE_CONTENT });
  return sql`exists (select 1 from ${courses} where ${courses.id} = ${options.courseId} and (${courses.status} = 'draft' or ${courses.examEnabled} = 0 or ${count} >= 2 * ${courses.examQuestionsPerTry}))`;
}

/** The lessons and quiz checks of the publish rules, on a target, for the course id column of the outer statement. */
function contentPublishableSql(options: { target: ContentTarget; courseId: AnyColumn }): SQL {
  const { target, courseId } = options;
  const lesson = target.lessons;
  const { quizQuestion } = aliasesOf(target);
  const liveQuiz = target.kind === "live" ? sql` and ${sql.identifier("quiz_question")}.${sql.identifier("removed_at")} is null` : sql``;
  return sql`exists (select 1 from ${lesson} where ${lesson.courseId} = ${courseId}${lessonIsLive(target) ? sql` and ${lessonIsLive(target)}` : sql``})
    and not exists (
      select 1 from ${lesson} where ${lesson.courseId} = ${courseId} and ${lesson.type} = 'quiz'${lessonIsLive(target) ? sql` and ${lessonIsLive(target)}` : sql``}
      and not exists (select 1 from ${fromAs({ table: target.questions, name: "quiz_question" })} where ${quizQuestion.lessonId} = ${lesson.id}${liveQuiz})
    )`;
}

/**
 * SQL that is true while the course in the outer statement (on courses) can be published: a category, at least one
 * live lesson, no live quiz lesson without a live question, and, with the exam on, a big enough exam pool (spec,
 * plan M5, M21). `questionsPerTry` is the course's own column, or a new value being saved.
 */
export function coursePublishableSql(options: { questionsPerTry: number | AnyColumn }): SQL {
  const { questionsPerTry } = options;
  return sql`(${courses.categoryId} is not null
    and ${contentPublishableSql({ target: LIVE_CONTENT, courseId: courses.id })}
    and (${courses.examEnabled} = 0 or ${examPoolBigEnoughSql({ questionsPerTry })}))`;
}

/**
 * The same rules on an open update (M23), for a statement on course_updates: its category, its lessons and quizzes, and
 * its own exam pool when its exam is on. Publishing an update checks this inside its first statement.
 */
export function updatePublishableSql(): SQL {
  const count = poolCountSql({ target: UPDATE_CONTENT, courseId: courseUpdates.courseId });
  return sql`(${courseUpdates.categoryId} is not null
    and ${contentPublishableSql({ target: UPDATE_CONTENT, courseId: courseUpdates.courseId })}
    and (${courseUpdates.examEnabled} = 0 or ${count} >= 2 * ${courseUpdates.examQuestionsPerTry}))`;
}

/** SQL that is true while the course in the outer statement (on courses) has a pool of at least 2 x questionsPerTry. */
export function examPoolBigEnoughSql(options: { questionsPerTry: number | AnyColumn }): SQL {
  return sql`${poolCountSql({ target: LIVE_CONTENT, courseId: courses.id })} >= 2 * ${options.questionsPerTry}`;
}

function questionFields(target: ContentTarget) {
  const table = target.questions;
  return {
    id: table.id,
    courseId: table.courseId,
    pool: table.pool,
    lessonId: table.lessonId,
    sectionId: table.sectionId,
    type: table.type,
    prompt: table.prompt,
    contentJson: table.contentJson,
    answerKeyJson: table.answerKeyJson,
    explanation: table.explanation,
    sortOrder: table.sortOrder,
    removedAt: questionRemovedAt(target),
    version: table.version,
    createdAt: table.createdAt,
    updatedAt: table.updatedAt,
  };
}

export function findQuestion(options: { db: Db; target: ContentTarget; id: string }): Promise<QuestionRow | undefined> {
  const { db, target, id } = options;
  return db.select(questionFields(target)).from(target.questions).where(eq(target.questions.id, id)).get();
}

/** A lesson quiz's live questions in order. */
export function listLiveQuestionsOfLesson(options: { db: Db; target: ContentTarget; lessonId: string }): Promise<QuestionRow[]> {
  const { db, target, lessonId } = options;
  const table = target.questions;
  return db
    .select(questionFields(target))
    .from(table)
    .where(and(eq(table.lessonId, lessonId), questionIsLive(target)))
    .orderBy(asc(table.sortOrder), asc(table.id))
    .all();
}

/** The course's live exam pool questions in live sections, oldest first inside each section. */
export function listLiveExamPool(options: { db: Db; target: ContentTarget; courseId: string }): Promise<QuestionRow[]> {
  const { db, target, courseId } = options;
  const table = target.questions;
  return db
    .select(questionFields(target))
    .from(table)
    .innerJoin(target.sections, eq(target.sections.id, table.sectionId))
    .where(and(eq(table.courseId, courseId), eq(table.pool, "exam"), questionIsLive(target), sectionIsLive(target)))
    .orderBy(asc(table.sortOrder), asc(table.id))
    .all();
}

/** Every live question of the course (quiz and exam, in live parents' order is not kept), for an update's review. */
export function listLiveQuestionsOfCourse(options: { db: Db; target: ContentTarget; courseId: string }): Promise<QuestionRow[]> {
  const { db, target, courseId } = options;
  const table = target.questions;
  return db
    .select(questionFields(target))
    .from(table)
    .where(and(eq(table.courseId, courseId), questionIsLive(target)))
    .orderBy(asc(table.sortOrder), asc(table.id))
    .all();
}

/** Live question counts per live quiz lesson of the course (lessons with none are left out). */
export function countLiveQuestionsByLesson(options: { db: Db; target: ContentTarget; courseId: string }) {
  const { db, target, courseId } = options;
  const table = target.questions;
  return db
    .select({ lessonId: table.lessonId, count: sql<number>`count(*)` })
    .from(table)
    .where(and(eq(table.courseId, courseId), eq(table.pool, "lesson"), questionIsLive(target)))
    .groupBy(table.lessonId)
    .all();
}

/** Live exam pool questions of the course, in live sections; optionally only one section's. */
export async function countLiveExamPool(options: { db: Db; target: ContentTarget; courseId: string; sectionId?: string }) {
  const { db, target, courseId, sectionId } = options;
  const table = target.questions;
  const row = await db
    .select({ count: sql<number>`count(*)` })
    .from(table)
    .innerJoin(target.sections, eq(target.sections.id, table.sectionId))
    .where(
      and(
        eq(table.courseId, courseId),
        eq(table.pool, "exam"),
        questionIsLive(target),
        sectionIsLive(target),
        sectionId === undefined ? undefined : eq(table.sectionId, sectionId),
      ),
    )
    .get();
  return row?.count ?? 0;
}

interface NextSortOrderOptions {
  target: ContentTarget;
  parent: { lessonId: string } | { sectionId: string };
}

function nextSortOrder(options: NextSortOrderOptions) {
  const { target, parent } = options;
  const table = target.questions;
  const where = "lessonId" in parent ? sql`${table.lessonId} = ${parent.lessonId}` : sql`${table.sectionId} = ${parent.sectionId}`;
  return sql<number>`(select coalesce(max(${table.sortOrder}) + 1, 0) from ${table} where ${where})`;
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
  target: ContentTarget;
  id: string;
  courseId: string;
  /** A lesson quiz question, or an exam pool question of a section. */
  parent: { lessonId: string } | { sectionId: string };
  fields: QuestionFields;
  now: number;
}

/** Adds the question at the end of its lesson quiz or section. The two-column keys refuse another course's parent. */
export function insertQuestionStatement(options: InsertQuestionOptions) {
  const { db, target, id, courseId, parent, fields, now } = options;
  const owner = "lessonId" in parent
    ? { pool: "lesson" as const, lessonId: parent.lessonId, sectionId: null }
    : { pool: "exam" as const, lessonId: null, sectionId: parent.sectionId };
  return db.insert(target.questions).values({
    id,
    courseId,
    ...owner,
    ...fields,
    sortOrder: nextSortOrder({ target, parent }),
    createdAt: now,
    updatedAt: now,
  });
}

export interface UpdateQuestionOptions {
  db: Db;
  target: ContentTarget;
  id: string;
  expectedVersion: number;
  fields: QuestionFields;
  /** Exam questions only: the section it tests (of the same course; the two-column key checks). */
  sectionId?: string;
  now: number;
}

/** Changes one live question only if the version still matches. */
export function updateQuestionStatement(options: UpdateQuestionOptions) {
  const { db, target, id, expectedVersion, fields, sectionId, now } = options;
  const table = target.questions;
  return db
    .update(table)
    .set({ ...fields, ...(sectionId === undefined ? {} : { sectionId }), version: expectedVersion + 1, updatedAt: now })
    .where(and(eq(table.id, id), eq(table.version, expectedVersion), questionIsLive(target)));
}

export interface SetQuestionOrderOptions {
  db: Db;
  target: ContentTarget;
  id: string;
  lessonId: string;
  sortOrder: number;
}

export function setQuestionOrderStatement(options: SetQuestionOrderOptions) {
  const { db, target, id, lessonId, sortOrder } = options;
  const table = target.questions;
  return db
    .update(table)
    .set({ sortOrder })
    .where(and(eq(table.id, id), eq(table.lessonId, lessonId), questionIsLive(target)));
}

export interface QuestionVersionOptions {
  db: Db;
  target: ContentTarget;
  id: string;
  expectedVersion: number;
}

/**
 * A question at this version. A live exam question is left alone if its removal would shrink a published course's
 * pool too far; inside an update the pool is free (publish checks it).
 */
function removableWhere(options: QuestionVersionOptions) {
  const { target, id, expectedVersion } = options;
  const table = target.questions;
  if (target.kind === "update") return and(eq(table.id, id), eq(table.version, expectedVersion));
  return and(
    eq(table.id, id),
    eq(table.version, expectedVersion),
    questionIsLive(target),
    or(ne(target.questions.pool, "exam"), examPoolStaysValidSql({ courseId: target.questions.courseId, excludeQuestionId: target.questions.id })),
  );
}

/** Hard delete. Exam tries that copied a live question (M10) restrict it. */
export function deleteQuestionStatement(options: QuestionVersionOptions) {
  return options.db.delete(options.target.questions).where(removableWhere(options));
}

/** Live questions only: an update row is deleted instead. */
export function softRemoveQuestionStatement(options: Omit<QuestionVersionOptions, "target"> & { now: number }) {
  const { db, expectedVersion, now } = options;
  return db
    .update(LIVE_CONTENT.questions)
    .set({ removedAt: now, version: expectedVersion + 1, updatedAt: now })
    .where(removableWhere({ ...options, target: LIVE_CONTENT }));
}

const liveQuestions = LIVE_CONTENT.questions;
const bumpRemoved = (now: number) => ({ removedAt: now, version: sql`${liveQuestions.version} + 1`, updatedAt: now });

/** Removes a live lesson's live quiz questions, with the lesson's own soft remove. */
export function softRemoveQuestionsOfLessonStatement(options: { db: Db; lessonId: string; now: number }) {
  const { db, lessonId, now } = options;
  return db
    .update(liveQuestions)
    .set(bumpRemoved(now))
    .where(and(eq(liveQuestions.lessonId, lessonId), questionIsLive(LIVE_CONTENT)));
}

/** Removes a live section's live exam questions and the quiz questions of its lessons, with the section's soft remove. */
export function softRemoveQuestionsOfSectionStatement(options: { db: Db; sectionId: string; now: number }) {
  const { db, sectionId, now } = options;
  const liveLessons = LIVE_CONTENT.lessons;
  const lessonIds = db.select({ id: liveLessons.id }).from(liveLessons).where(eq(liveLessons.sectionId, sectionId));
  return db
    .update(liveQuestions)
    .set(bumpRemoved(now))
    .where(and(questionIsLive(LIVE_CONTENT), or(eq(liveQuestions.sectionId, sectionId), inArray(liveQuestions.lessonId, lessonIds))));
}

/**
 * Hard delete of every question of a course, removed ones too (a draft replaced from a course file, M22; an update
 * replaced from one, M23). Exam tries that copied a live question restrict it.
 */
export function deleteQuestionsOfCourseStatement(options: { db: Db; target: ContentTarget; courseId: string }) {
  const { db, target, courseId } = options;
  return db.delete(target.questions).where(eq(target.questions.courseId, courseId));
}
