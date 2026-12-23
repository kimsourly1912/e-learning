import { and, eq, getTableColumns, inArray, isNull, ne, or, sql } from "drizzle-orm";
import type { SQL, SQLWrapper } from "drizzle-orm";
import type { SQLiteColumn, SQLiteTable } from "drizzle-orm/sqlite-core";
import { courses, courseUpdates, lessons, questions, sections, updateLessons, updateQuestions, updateSections } from "#server/db/schema/courses";
import { hiddenSlugFromTitle } from "#shared/courses";
import type { Db } from "#server/utils/db";
import { updatePublishableSql } from "./questions.repository";

// Private course updates (M23, decision 0059): the course_updates row, starting an update (copies of the live rows with
// their ids) and the set-based statements that apply one to the live tables. Reads run; writes return statements for
// runBatch. Every statement is set-based (INSERT ... SELECT, UPDATE ... WHERE EXISTS), so a 200-lesson course publishes
// in a fixed number of statements.

export type CourseUpdateRow = typeof courseUpdates.$inferSelect;

export function findCourseUpdate(options: { db: Db; courseId: string }) {
  const { db, courseId } = options;
  return db.select().from(courseUpdates).where(eq(courseUpdates.courseId, courseId)).get();
}

/** The ids of this author's courses that have an open update (the author's course list). */
export async function listCourseIdsWithUpdate(options: { db: Db; ownerId: string }) {
  const { db, ownerId } = options;
  const rows = await db
    .select({ courseId: courseUpdates.courseId })
    .from(courseUpdates)
    .innerJoin(courses, eq(courses.id, courseUpdates.courseId))
    .where(eq(courses.ownerId, ownerId))
    .all();
  return rows.map((row) => row.courseId);
}

/**
 * The open updates of one page of the course list (decision 0073), in one query. At most 100 ids: D1 binds no more than
 * 100 values in a statement.
 */
export function listUpdateVersions(options: { db: Db; courseIds: string[] }) {
  const { db, courseIds } = options;
  return db
    .select({ courseId: courseUpdates.courseId, id: courseUpdates.id, title: courseUpdates.title, version: courseUpdates.version, fileVersion: courseUpdates.fileVersion })
    .from(courseUpdates)
    .where(inArray(courseUpdates.courseId, courseIds))
    .all();
}

/** The cover keys of open updates of these courses (the daily job's unsaved upload check). */
export async function listUpdateCoversByCourseIds(options: { db: Db; ids: string[] }) {
  const { db, ids } = options;
  if (ids.length === 0) return [];
  return db.select({ id: courseUpdates.courseId, coverKey: courseUpdates.coverKey }).from(courseUpdates).where(inArray(courseUpdates.courseId, ids)).all();
}

/** Every open update's id (the daily job keeps the render trees of these and deletes the rest). */
export async function listCourseUpdateIds(db: Db) {
  const rows = await db.select({ id: courseUpdates.id }).from(courseUpdates).all();
  return rows.map((row) => row.id);
}

/**
 * The select list for an INSERT ... SELECT into `into`: its columns in its own order (drizzle writes the insert's
 * column list from the table), each taken from `from` by the same key unless `values` gives it.
 */
function copySelect(options: { into: SQLiteTable; from: Record<string, SQLWrapper>; values?: Record<string, SQLWrapper> }) {
  const { into, from, values = {} } = options;
  const fields: Record<string, SQLWrapper> = {};
  for (const key of Object.keys(getTableColumns(into))) {
    const value = values[key] ?? from[key];
    if (!value) throw new Error(`copySelect: no value for ${key}`);
    fields[key] = value;
  }
  return fields;
}

function selectSql(options: { db: Db; fields: Record<string, SQLWrapper>; from: SQLiteTable; where: SQL | undefined }): SQL {
  const { db, fields, from, where } = options;
  return db.select(fields as Record<string, SQLiteColumn>).from(from).where(where).getSQL();
}

export interface StartUpdateOptions {
  db: Db;
  courseId: string;
  updateId: string;
  /** The live course version the author saw. */
  expectedVersion: number;
  now: number;
}

/**
 * The statements that open an update, in order: the course_updates row copied from the live course (only while it has
 * left draft, is at `expectedVersion` and has no update: expect 1 row), then its live sections, lessons and questions
 * with their ids and versions. Removed rows stay behind. Each copied row moves the update's version on (triggers).
 */
export function startUpdateStatements(options: StartUpdateOptions) {
  const { db, courseId, updateId, expectedVersion, now } = options;
  const course = db
    .insert(courseUpdates)
    .select(selectSql({
      db,
      fields: copySelect({
        into: courseUpdates,
        from: getTableColumns(courses),
        values: {
          courseId: courses.id,
          id: sql`${updateId}`,
          baseVersion: courses.version,
          // Above the live version, so a number read from the live course never matches its update: both count their
          // rows now, and a stale replace would delete the update's edits (decision 0072).
          version: sql`${courses.version} + 1`,
          // A person's start holds no file yet, whatever the course was made from; a replace sets it at its end.
          fileVersion: sql`null`,
          applying: sql`0`,
          createdAt: sql`${now}`,
          updatedAt: sql`${now}`,
        },
      }),
      from: courses,
      where: and(eq(courses.id, courseId), eq(courses.version, expectedVersion), ne(courses.status, "draft")),
    }))
    .onConflictDoNothing();
  const liveSection = and(eq(sections.courseId, courseId), isNull(sections.removedAt));
  const sectionRows = db.insert(updateSections).select(selectSql({
    db,
    fields: copySelect({ into: updateSections, from: getTableColumns(sections) }),
    from: sections,
    where: liveSection,
  }));
  const liveLessonIds = db.select({ id: lessons.id }).from(lessons).where(and(eq(lessons.courseId, courseId), isNull(lessons.removedAt)));
  const liveSectionIds = db.select({ id: sections.id }).from(sections).where(liveSection);
  const lessonRows = db.insert(updateLessons).select(selectSql({
    db,
    fields: copySelect({ into: updateLessons, from: getTableColumns(lessons) }),
    from: lessons,
    where: and(eq(lessons.courseId, courseId), isNull(lessons.removedAt), inArray(lessons.sectionId, liveSectionIds)),
  }));
  const questionRows = db.insert(updateQuestions).select(selectSql({
    db,
    fields: copySelect({ into: updateQuestions, from: getTableColumns(questions) }),
    from: questions,
    where: and(
      eq(questions.courseId, courseId),
      isNull(questions.removedAt),
      or(inArray(questions.lessonId, liveLessonIds), inArray(questions.sectionId, liveSectionIds)),
    ),
  }));
  return { course, sectionRows, lessonRows, questionRows };
}

export interface UpdateDetailsChanges {
  title?: string;
  summary?: string;
  description?: string;
  categoryId?: string;
  coverKey?: string | null;
  examQuestionsPerTry?: number;
  examEnabled?: boolean;
}

/**
 * Saves an open update's course details at this update version and moves the version on (with no changes it only
 * moves the version, which is how a reorder of the update's sections claims it). No pool guard: inside an update the
 * pool and quiz rules are free, and publish checks them. With `updateId`, only while that update is the open one: a later
 * update of the course can reach the same number (decision 0073).
 */
export function updateCourseUpdateStatement(options: { db: Db; courseId: string; updateId?: string; expectedVersion: number; changes: UpdateDetailsChanges; now: number }) {
  const { db, courseId, updateId, expectedVersion, changes, now } = options;
  return db
    .update(courseUpdates)
    .set({ ...changes, version: expectedVersion + 1, updatedAt: now })
    .where(and(
      eq(courseUpdates.courseId, courseId),
      updateId === undefined ? undefined : eq(courseUpdates.id, updateId),
      eq(courseUpdates.version, expectedVersion),
      eq(courseUpdates.applying, 0),
    ));
}

/** Remembers the open update's version as the one its course file was saved at: the last content step of a replace's batch. */
export function markUpdateFileVersionStatement(options: { db: Db; courseId: string }) {
  const { db, courseId } = options;
  return db.update(courseUpdates).set({ fileVersion: sql`${courseUpdates.version}` }).where(eq(courseUpdates.courseId, courseId));
}

/**
 * Proves inside a batch that the course's update is still open (guard 1 row). Every write to an update's content runs
 * it first, so a write racing a publish or discard fails cleanly instead of on a foreign key.
 */
export function touchOpenUpdateStatement(options: { db: Db; courseId: string; now: number }) {
  const { db, courseId, now } = options;
  return db.update(courseUpdates).set({ updatedAt: now }).where(and(eq(courseUpdates.courseId, courseId), eq(courseUpdates.applying, 0)));
}

/**
 * Keeps an open update's baseline in step when the live course's status changes (publish or unpublish moves the live
 * version on). Status isn't part of an update, so the update stays publishable. 0 or 1 rows.
 */
export function followLiveVersionStatement(options: { db: Db; courseId: string; fromVersion: number }) {
  const { db, courseId, fromVersion } = options;
  return db
    .update(courseUpdates)
    .set({ baseVersion: fromVersion + 1 })
    .where(and(eq(courseUpdates.courseId, courseId), eq(courseUpdates.baseVersion, fromVersion)));
}

/** Deletes the update at this version (discard; its rows go with it, cascade). */
export function deleteCourseUpdateStatement(options: { db: Db; courseId: string; expectedVersion?: number }) {
  const { db, courseId, expectedVersion } = options;
  return db
    .delete(courseUpdates)
    .where(and(eq(courseUpdates.courseId, courseId), expectedVersion === undefined ? undefined : eq(courseUpdates.version, expectedVersion)));
}

/**
 * Publish step 1: claims the update for applying, only while it is at `expectedVersion`, not already being applied,
 * based on the live course version as it is now, and ready to publish by the same rules as a draft, checked on the
 * update's own rows (decision 0012). Expect 1 row. applying = 1 lets the live guard triggers through for this batch.
 */
export function claimUpdateForPublishStatement(options: { db: Db; courseId: string; expectedVersion: number }) {
  const { db, courseId, expectedVersion } = options;
  return db
    .update(courseUpdates)
    .set({ applying: 1 })
    .where(and(
      eq(courseUpdates.courseId, courseId),
      eq(courseUpdates.version, expectedVersion),
      eq(courseUpdates.applying, 0),
      sql`${courseUpdates.baseVersion} = (select ${courses.version} from ${courses} where ${courses.id} = ${courseUpdates.courseId} and ${courses.takenDownAt} is null)`,
      updatePublishableSql(),
    ));
}

/**
 * Publish step 2: the live course row takes the update's details; status and published_at stay. Expect 1 row. The claim
 * (step 1) already proved the live version equals the update's base, inside the same batch.
 */
export function applyUpdateToCourseStatement(options: { db: Db; update: CourseUpdateRow; now: number }) {
  const { db, update, now } = options;
  return db
    .update(courses)
    .set({
      title: update.title,
      slug: hiddenSlugFromTitle({ title: update.title, fallback: "course" }),
      summary: update.summary,
      description: update.description,
      coverKey: update.coverKey,
      categoryId: update.categoryId,
      examEnabled: update.examEnabled,
      examQuestionsPerTry: update.examQuestionsPerTry,
      version: update.baseVersion + 1,
      updatedAt: now,
    })
    .where(eq(courses.id, update.courseId));
}

interface ContentPair {
  live: typeof sections | typeof lessons | typeof questions;
  update: typeof updateSections | typeof updateLessons | typeof updateQuestions;
  /** Columns whose change is a content change: the row's version moves on. */
  content: string[];
  /** Columns whose change only places the row (order, section): copied without moving the version on, as a reorder does. */
  placement: string[];
}

const SECTION_PAIR: ContentPair = { live: sections, update: updateSections, content: ["title"], placement: ["sortOrder"] };
const LESSON_PAIR: ContentPair = {
  live: lessons,
  update: updateLessons,
  content: ["title", "slug", "description", "durationSeconds", "videoSource", "videoRef", "documentBody", "pdfKey"],
  placement: ["sectionId", "sortOrder"],
};
const QUESTION_PAIR: ContentPair = {
  live: questions,
  update: updateQuestions,
  content: ["lessonId", "sectionId", "type", "prompt", "contentJson", "answerKeyJson", "explanation"],
  placement: ["sortOrder"],
};

/** The columns whose change moves a row's version on at publish, by table. */
export const CONTENT_FIELDS = {
  sections: SECTION_PAIR.content,
  lessons: LESSON_PAIR.content,
  questions: QUESTION_PAIR.content,
} as const;

/** The columns the review compares, by table (field names as the API shows them). */
export const COMPARED_FIELDS = {
  sections: [...SECTION_PAIR.content, ...SECTION_PAIR.placement],
  lessons: [...LESSON_PAIR.content, ...LESSON_PAIR.placement],
  questions: [...QUESTION_PAIR.content, ...QUESTION_PAIR.placement],
} as const;

interface ColumnOptions {
  table: SQLiteTable;
  key: string;
}

function column(options: ColumnOptions) {
  const { table, key } = options;
  const found = getTableColumns(table)[key];
  if (!found) throw new Error(`no column ${key}`);
  return found;
}

interface DiffersOptions {
  pair: ContentPair;
  keys: string[];
  other: SQLiteTable;
}

/** `a is not b` for each column, joined by or: null-safe "differs". */
function differs(options: DiffersOptions) {
  const { pair, keys, other } = options;
  return sql.join(keys.map((key) => sql`${column({ table: other, key })} is not ${column({ table: pair.live, key })}`), sql` or `);
}

/**
 * Publish step 3 for one table, in order: live rows whose columns differ from their update row take them (the version
 * moves on only when content changed, not for a move or reorder), update rows with no live row are inserted (version 1),
 * and live rows the update lacks are soft-removed (version on). Unchanged rows aren't touched. Inserts come before
 * updates so a lesson can move into a new section; the caller orders the tables parents first.
 */
function applyTableStatements(options: { db: Db; pair: ContentPair; courseId: string; now: number }) {
  const { db, pair, courseId, now } = options;
  const live = pair.live;
  const update = pair.update;
  const liveId = column({ table: live, key: "id" });
  const updateId = column({ table: update, key: "id" });
  const liveCourse = column({ table: live, key: "courseId" });
  const liveRemoved = column({ table: live, key: "removedAt" });
  const liveVersion = column({ table: live, key: "version" });
  const sameRow = sql`${updateId} = ${liveId}`;
  const fromUpdate = (key: string) => sql`(select ${column({ table: update, key })} from ${update} where ${sameRow})`;

  const insert = db.insert(live as typeof sections).select(selectSql({
    db,
    fields: copySelect({
      into: live,
      from: getTableColumns(update) as Record<string, SQLWrapper>,
      values: { removedAt: sql`null`, version: sql`1`, createdAt: sql`${now}`, updatedAt: sql`${now}` },
    }),
    from: update,
    where: and(eq(column({ table: update, key: "courseId" }), courseId), sql`not exists (select 1 from ${live} where ${liveId} = ${updateId})`),
  }));

  const keys = [...pair.content, ...pair.placement];
  const set: Record<string, SQL> = {};
  for (const key of keys) set[key] = fromUpdate(key);
  const contentChanged = sql`exists (select 1 from ${update} where ${sameRow} and (${differs({ pair, keys: pair.content, other: update })}))`;
  set.version = sql`case when ${contentChanged} then ${liveVersion} + 1 else ${liveVersion} end`;
  set.updatedAt = sql`${now}`;
  const change = db
    .update(live as typeof sections)
    .set(set)
    .where(and(
      eq(liveCourse, courseId),
      isNull(liveRemoved),
      sql`exists (select 1 from ${update} where ${sameRow} and (${differs({ pair, keys, other: update })}))`,
    ));

  const remove = db
    .update(live as typeof sections)
    .set({ removedAt: now, version: sql`${liveVersion} + 1`, updatedAt: now })
    .where(and(eq(liveCourse, courseId), isNull(liveRemoved), sql`not exists (select 1 from ${update} where ${sameRow})`));
  return { insert, change, remove };
}

/**
 * Publish step 3: the live sections, lessons and questions become the update's. Parents are inserted and changed
 * before children (a lesson may move into a new section), and removed after them.
 */
export function applyUpdateContentStatements(options: { db: Db; courseId: string; now: number }) {
  const { db, courseId, now } = options;
  const [sectionSteps, lessonSteps, questionSteps] = [SECTION_PAIR, LESSON_PAIR, QUESTION_PAIR].map((pair) => applyTableStatements({ db, pair, courseId, now }));
  return [
    sectionSteps!.insert, sectionSteps!.change,
    lessonSteps!.insert, lessonSteps!.change,
    questionSteps!.insert, questionSteps!.change,
    questionSteps!.remove, lessonSteps!.remove, sectionSteps!.remove,
  ];
}

/** Sets a just-started update's course details (a course file replacing a course that has left draft). */
export function setCourseUpdateDetailsStatement(options: { db: Db; courseId: string; changes: UpdateDetailsChanges; now: number }) {
  const { db, courseId, changes, now } = options;
  return db.update(courseUpdates).set({ ...changes, updatedAt: now }).where(and(eq(courseUpdates.courseId, courseId), eq(courseUpdates.applying, 0)));
}
