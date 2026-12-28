import type { AuditAction } from "#shared/audit";
import type { CourseCoverInput, CourseCreateInput, CourseUpdateInput, CourseVersionInput } from "#shared/contracts/course";
import { auditEventStatement } from "#server/features/audit";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { BatchStep } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { isForeignKeyViolation } from "#server/utils/db-errors";
import type { FileStore } from "#server/utils/file-store";
import { newId } from "#server/utils/ids";
import { countCourseRowsByOwner, countCourseRowsByStatus, listAdminCourseRowsByIds } from "./admin-courses.repository";
import { countPublishedCourseRows } from "./catalog.repository";
import { LIVE_CONTENT, UPDATE_CONTENT } from "./content-target";
import { editTargetOf, readTargetOf, runContentBatch, runCourseBatch } from "./content-target.service";
import type { CourseTarget } from "./content-target.service";
import { findCourseUpdate, followLiveVersionStatement, listCourseIdsWithUpdate, listUpdateVersions, updateCourseUpdateStatement } from "./course-updates.repository";
import type { UpdateDetailsChanges } from "./course-updates.repository";
import {
  categoryNotFoundError,
  categoryRequiredError,
  courseArchivedError,
  courseHasLearnersError,
  courseNotDeletableError,
  courseNotFoundError,
  courseNotReadyError,
  courseTakenDownError,
  examPoolTooSmallError,
  invalidCourseStateError,
  updateNotStartedError,
  versionConflictError,
} from "./courses.errors";
import { toCourseListItem, toCourseSummaryView, toCourseView } from "./courses.mappers";
import {
  listOwnedCourseIdRows,
  archiveCourseStatement,
  deleteCourseStatement,
  findCourse,
  insertCourseStatement,
  listCoursePageRows,
  listCourseRows,
  publishCourseStatement,
  restoreArchivedCourseStatement,
  unpublishCourseStatement,
  updateCourseStatement,
} from "./courses.repository";
import type { CourseChanges, CourseRow } from "./courses.repository";
import type { AuthorContext } from "./courses.types";
import { documentTreeKey, lessonFileKeys, lessonUploadKeys } from "./document.rules";
import { fileKey, readPicture } from "./files.rules";
import { r2DeleteSteps, readUpload, withStoredFile } from "./files.service";
import { listLessonFilesOfCourse, listLiveLessonSummaries } from "./lessons.repository";
import { canPublish, canUnpublish, publishProblems } from "./publish.rules";
import { countLiveExamPool, countLiveQuestionsByLesson } from "./questions.repository";
import { listLiveSections } from "./sections.repository";
import { examPoolMinimum } from "#shared/questions";

export async function listCourses(options: { db: Db; actorId: string }) {
  const { db, actorId } = options;
  const rows = await listCourseRows({ db, ownerId: actorId });
  const withUpdate = new Set(await listCourseIdsWithUpdate({ db, ownerId: actorId }));
  return rows.map((row) => toCourseSummaryView({ row, hasUpdate: withUpdate.has(row.id) }));
}

/** Which of these courses the user owns, drafts included. */
export async function listOwnedCourseIds(options: { db: Db; ownerId: string; ids: string[] }) {
  return (await listOwnedCourseIdRows(options)).map((row) => row.id);
}

/** How many courses each of these users owns, drafts included (the admin's account pages, M28). Who owns none is missing. */
export async function countCoursesByOwner(options: { db: Db; ownerIds: string[] }) {
  const rows = await countCourseRowsByOwner(options);
  return new Map(rows.map((row) => [row.ownerId, Number(row.courses)]));
}

/** Courses by id as the admin's pages show them (M28). A draft is missing, like a course that doesn't exist. */
export async function getAdminCourses(options: { db: Db; ids: string[] }) {
  const rows = options.ids.length === 0 ? [] : await listAdminCourseRowsByIds(options);
  return new Map(rows.map((row) => [row.id, row]));
}

/** The whole site's courses by status, and how many learners can open, for the admin's stats (M28). */
export async function countCoursesByStatus(db: Db) {
  const counts = { draft: 0, published: 0, unpublished: 0, takenDown: 0, openToLearners: await countPublishedCourseRows(db) };
  for (const row of await countCourseRowsByStatus(db)) {
    counts[row.status] = Number(row.courses);
    counts.takenDown += Number(row.takenDown);
  }
  return counts;
}

/** Courses in one page of the API's list. No more than D1 binds in one statement (listUpdateVersions). */
export const COURSE_PAGE_SIZE = 100;

export interface ListCoursePageOptions {
  db: Db;
  actorId: string;
  /** The last course id of the page before. */
  after?: string;
}

/**
 * One page of the author's own courses, newest first, with what a replace needs (decision 0073). Two queries whatever the
 * page holds. A course published or edited between them gives an older version, which a replace answers with 409.
 */
export async function listCoursePage(options: ListCoursePageOptions) {
  const { db, actorId, after } = options;
  // One more than a page tells if there is a next one.
  const rows = await listCoursePageRows({ db, ownerId: actorId, after, limit: COURSE_PAGE_SIZE + 1 });
  const page = rows.slice(0, COURSE_PAGE_SIZE);
  const updates = new Map((await listUpdateVersions({ db, courseIds: page.map((row) => row.id) })).map((update) => [update.courseId, update]));
  return {
    courses: page.map((row) => toCourseListItem({ row, update: updates.get(row.id) ?? null })),
    nextAfter: rows.length > COURSE_PAGE_SIZE ? page.at(-1)!.id : null,
  };
}

interface BuildCourseViewOptions {
  db: Db;
  target: CourseTarget;
}

/**
 * The course view of a target: the live course, or (M23) the course as its open update has it. The update's details
 * replace the live ones, and its version is the one course-level edits send.
 */
async function buildCourseView(options: BuildCourseViewOptions) {
  const { db, target } = options;
  const { content, update } = target;
  const course: CourseRow = update
    ? {
        ...target.course,
        title: update.title,
        summary: update.summary,
        description: update.description,
        coverKey: update.coverKey,
        categoryId: update.categoryId,
        examEnabled: update.examEnabled,
        examQuestionsPerTry: update.examQuestionsPerTry,
        version: update.version,
      }
    : target.course;
  const courseId = course.id;
  const [sections, lessons, counts, examPoolSize] = await Promise.all([
    listLiveSections({ db, target: content, courseId }),
    listLiveLessonSummaries({ db, target: content, courseId }),
    countLiveQuestionsByLesson({ db, target: content, courseId }),
    countLiveExamPool({ db, target: content, courseId }),
  ]);
  const questionCounts = new Map(counts.map((row) => [row.lessonId ?? "", row.count]));
  const problems = publishProblems({
    categoryId: course.categoryId,
    liveLessons: lessons.length,
    quizLessonsWithoutQuestions: lessons.filter((lesson) => lesson.type === "quiz" && !questionCounts.get(lesson.id)).length,
    examPoolSize,
    examQuestionsPerTry: course.examQuestionsPerTry,
    examEnabled: course.examEnabled,
  });
  return toCourseView({ course, liveVersion: target.course.version, update, sections, lessons, questionCounts, examPoolSize, publishProblems: problems });
}

/**
 * The course with its live sections and lessons in order, its exam pool size and what still blocks publishing: its
 * open update's when it has one (M23). 404 COURSE_NOT_FOUND if it doesn't exist.
 */
export async function getCourseView(options: { db: Db; actorId: string; id: string }) {
  const { db, actorId, id } = options;
  return buildCourseView({ db, target: await readTargetOf({ db, actorId, courseId: id }) });
}

export interface CreateCourseOptions extends AuthorContext {
  input: CourseCreateInput;
}

/** A new draft course (free, no category yet). Its address is its id (decision 0054). */
export async function createCourse(options: CreateCourseOptions) {
  const { db, actorId, requestId, now, input } = options;
  const id = newId();
  await runBatch({
    db,
    steps: [
      { statement: insertCourseStatement({ db, id, ownerId: actorId, title: input.title, now }) },
      { statement: auditEventStatement({ db, actorId, action: "course.create", targetType: "course", targetId: id, requestId, now }) },
    ],
  });
  return getCourseView({ db, actorId, id });
}

interface SaveCourseChangesOptions extends AuthorContext {
  id: string;
  expectedVersion: number;
  changes: CourseChanges;
  action: AuditAction;
  metadata?: Record<string, string | number | boolean | null>;
  extraSteps?: BatchStep[];
  /** When a guard failed but the version still matches: the error that explains it (or undefined). */
  explainGuardFailure?: () => Promise<Error | undefined>;
}

/** One guarded update of the course plus its audit row (and any outbox steps), in one batch. */
async function saveCourseChanges(options: SaveCourseChangesOptions) {
  const { db, actorId, requestId, now, id, expectedVersion, changes, action, metadata, extraSteps = [], explainGuardFailure } = options;
  try {
    await runCourseBatch({
      db,
      steps: [
        { statement: updateCourseStatement({ db, id, expectedVersion, changes, now }), expectRows: 1 },
        { statement: auditEventStatement({ db, actorId, action, targetType: "course", targetId: id, metadata, requestId, now }) },
        ...extraSteps,
      ],
    });
  } catch (error) {
    if (isBatchGuardError(error)) {
      const latest = await findCourse({ db, id, ownerId: actorId });
      if (!latest) throw courseNotFoundError();
      if (latest.version === expectedVersion) throw (await explainGuardFailure?.()) ?? versionConflictError(latest.version);
      throw versionConflictError(latest.version);
    }
    // The only foreign key an update of a course can break is its category.
    if (isForeignKeyViolation(error)) throw categoryNotFoundError();
    throw error;
  }
}

interface SaveUpdateDetailsOptions extends AuthorContext {
  target: CourseTarget;
  expectedVersion: number;
  changes: UpdateDetailsChanges;
  action: AuditAction;
  metadata?: Record<string, string | number | boolean | null>;
}

/**
 * One guarded save of an open update's course details at its version (M23), with its audit row. No pool or quiz
 * rules: inside an update they are free, and publish checks them. Saves inside an update queue no R2 deletes: the
 * old file may still be the live one, and publish or discard deletes what nothing uses.
 */
async function saveUpdateDetails(options: SaveUpdateDetailsOptions) {
  const { db, actorId, requestId, now, target, expectedVersion, changes, action, metadata } = options;
  const id = target.course.id;
  if (target.update && target.update.version !== expectedVersion) throw versionConflictError(target.update.version);
  try {
    await runContentBatch({
      db,
      target,
      now,
      steps: [
        { statement: updateCourseUpdateStatement({ db, courseId: id, expectedVersion, changes, now }), expectRows: 1 },
        { statement: auditEventStatement({ db, actorId, action, targetType: "course", targetId: id, metadata: { ...metadata, update: true }, requestId, now }) },
      ],
    });
  } catch (error) {
    if (!isBatchGuardError(error)) throw error;
    const latest = await readTargetOf({ db, actorId, courseId: id });
    if (!latest.update) throw updateNotStartedError();
    throw versionConflictError(latest.update.version);
  }
}

export interface UpdateCourseOptions extends AuthorContext {
  input: CourseUpdateInput;
}

/**
 * Saves the course's details. Sends the version it loaded: a stale one gets 409 VERSION_CONFLICT. Once a course
 * left draft:
 * - it must keep a category (the table check refuses clearing it; the service refuses first, clearly);
 * - while its exam is on, its exam pool must stay at least 2 x questions per try, so a higher number, or turning the
 *   exam on (M21), is refused if the pool is too small (409 EXAM_POOL_TOO_SMALL; also guarded inside the update's
 *   SQL). Turning the exam off is always allowed: open tries are left for the sweep.
 * A new title also rewrites the hidden slug; the address (the id) never changes (decision 0054).
 */
export async function updateCourse(options: UpdateCourseOptions) {
  const { input, ...context } = options;
  const { db, actorId } = context;
  const { id, expectedVersion, title, summary, description, categoryId, examQuestionsPerTry, examEnabled } = input;
  const target = await editTargetOf({ db, actorId, courseId: id });
  if (target.update) {
    if (categoryId === null) throw categoryRequiredError();
    const changes: UpdateDetailsChanges = { title, summary, description, categoryId };
    if (examQuestionsPerTry !== undefined) changes.examQuestionsPerTry = examQuestionsPerTry;
    if (examEnabled !== undefined) changes.examEnabled = examEnabled;
    await saveUpdateDetails({ ...context, target, expectedVersion, changes, action: "course.update", metadata: examEnabled === undefined ? undefined : { examEnabled } });
    return getCourseView({ db, actorId, id });
  }
  const current = target.course;
  if (current.version !== expectedVersion) throw versionConflictError(current.version);
  if (current.status !== "draft" && categoryId === null) throw categoryRequiredError();
  const perTry = examQuestionsPerTry ?? current.examQuestionsPerTry;
  const perTryChanged = perTry !== current.examQuestionsPerTry;
  const enabled = examEnabled ?? current.examEnabled;
  const enabledChanged = enabled !== current.examEnabled;
  const needsPool = current.status !== "draft" && enabled && (perTryChanged || enabledChanged);
  const poolCheck = () => (needsPool ? poolTooSmallFor({ db, courseId: id, examQuestionsPerTry: perTry }) : Promise.resolve(undefined));
  const tooSmall = await poolCheck();
  if (tooSmall) throw tooSmall;

  await saveCourseChanges({
    ...context,
    id,
    expectedVersion,
    changes: {
      title,
      summary,
      description,
      categoryId,
      ...(perTryChanged ? { examQuestionsPerTry: perTry } : {}),
      ...(enabledChanged ? { examEnabled: enabled } : {}),
    },
    metadata: enabledChanged ? { examEnabled: enabled } : undefined,
    action: "course.update",
    // The pool may have shrunk (another tab removed questions) between the check and the save.
    explainGuardFailure: poolCheck,
  });
  return getCourseView({ db, actorId, id });
}

/** The 409 EXAM_POOL_TOO_SMALL error if the live pool holds fewer than 2 x examQuestionsPerTry questions. */
async function poolTooSmallFor(options: { db: Db; courseId: string; examQuestionsPerTry: number }) {
  const { db, courseId, examQuestionsPerTry } = options;
  const size = await countLiveExamPool({ db, target: LIVE_CONTENT, courseId });
  const minimum = examPoolMinimum(examQuestionsPerTry);
  return size < minimum ? examPoolTooSmallError({ size, minimum }) : undefined;
}

export interface ChangeCourseStatusOptions extends AuthorContext {
  input: CourseVersionInput;
}

/**
 * Publishes a draft or unpublished course. The publish rules (a category, a live lesson, questions in every quiz
 * lesson, an exam pool of at least 2 x questions per try) are checked here for a clear 409 COURSE_NOT_READY, and
 * again inside the update's SQL, so a question removed by another tab in between can't slip through. The same for a
 * course the admin took down (M28): 409 COURSE_TAKEN_DOWN, and an archived one: 409 COURSE_ARCHIVED. The first publish sets published_at.
 */
export async function publishCourse(options: ChangeCourseStatusOptions) {
  const { input, ...context } = options;
  const { db, actorId, requestId, now } = context;
  const { id, expectedVersion } = input;
  const course = await findCourse({ db, id, ownerId: actorId });
  if (!course) throw courseNotFoundError();
  if (course.archivedAt !== null) throw courseArchivedError();
  if (!canPublish(course.status)) throw invalidCourseStateError("The course is already published");
  if (course.takenDownAt !== null) throw courseTakenDownError();
  if (course.version !== expectedVersion) throw versionConflictError(course.version);
  const before = await buildCourseView({ db, target: { content: LIVE_CONTENT, course, update: null } });
  if (before.publishProblems.length > 0) throw courseNotReadyError(before.publishProblems);

  try {
    await runCourseBatch({
      db,
      steps: [
        { statement: publishCourseStatement({ db, id, expectedVersion, now }), expectRows: 1 },
        {
          statement: auditEventStatement({
            db, actorId, action: "course.publish", targetType: "course", targetId: id, metadata: { firstPublish: course.publishedAt === null }, requestId, now,
          }),
        },
        // An open update (M23) follows the live version: status isn't part of it.
        { statement: followLiveVersionStatement({ db, courseId: id, fromVersion: expectedVersion }) },
      ],
    });
  } catch (error) {
    if (!isBatchGuardError(error)) throw error;
    const latest = await findCourse({ db, id, ownerId: actorId });
    if (!latest) throw courseNotFoundError();
    if (latest.archivedAt !== null) throw courseArchivedError();
    if (!canPublish(latest.status)) throw invalidCourseStateError("The course is already published");
    if (latest.takenDownAt !== null) throw courseTakenDownError();
    if (latest.version !== expectedVersion) throw versionConflictError(latest.version);
    const view = await buildCourseView({ db, target: { content: LIVE_CONTENT, course: latest, update: null } });
    throw courseNotReadyError(view.publishProblems);
  }
  return getCourseView({ db, actorId, id });
}

/** Takes a published course out of the catalog. It stays unpublished until published again; never back to draft. */
export async function unpublishCourse(options: ChangeCourseStatusOptions) {
  const { input, ...context } = options;
  const { db, actorId, requestId, now } = context;
  const { id, expectedVersion } = input;
  const course = await findCourse({ db, id, ownerId: actorId });
  if (!course) throw courseNotFoundError();
  if (!canUnpublish(course.status)) throw invalidCourseStateError("Only a published course can be unpublished");
  if (course.version !== expectedVersion) throw versionConflictError(course.version);

  try {
    await runBatch({
      db,
      steps: [
        { statement: unpublishCourseStatement({ db, id, expectedVersion, now }), expectRows: 1 },
        { statement: auditEventStatement({ db, actorId, action: "course.unpublish", targetType: "course", targetId: id, requestId, now }) },
        { statement: followLiveVersionStatement({ db, courseId: id, fromVersion: expectedVersion }) },
      ],
    });
  } catch (error) {
    if (!isBatchGuardError(error)) throw error;
    const latest = await findCourse({ db, id, ownerId: actorId });
    if (!latest) throw courseNotFoundError();
    if (!canUnpublish(latest.status)) throw invalidCourseStateError("Only a published course can be unpublished");
    throw versionConflictError(latest.version);
  }
  return getCourseView({ db, actorId, id });
}

/**
 * Archives the author's course, whatever its status (decision 0086): out of their normal list and read-only until
 * restored. A published one is unpublished by the same statement, so who started it can still finish. An open update stays
 * and follows the live version. 409 INVALID_STATE when it is archived already.
 */
export async function archiveCourse(options: ChangeCourseStatusOptions) {
  const { input, ...context } = options;
  const { db, actorId, requestId, now } = context;
  const { id, expectedVersion } = input;
  const course = await requireAtVersion({ db, actorId, id, expectedVersion, archived: false });
  try {
    await runBatch({
      db,
      steps: [
        { statement: archiveCourseStatement({ db, id, ownerId: actorId, expectedVersion, now }), expectRows: 1 },
        {
          statement: auditEventStatement({
            db, actorId, action: "course.archive", targetType: "course", targetId: id, metadata: { unpublished: course.status === "published" }, requestId, now,
          }),
        },
        { statement: followLiveVersionStatement({ db, courseId: id, fromVersion: expectedVersion }) },
      ],
    });
  } catch (error) {
    if (!isBatchGuardError(error)) throw error;
    throw versionConflictError((await requireAtVersion({ db, actorId, id, archived: false })).version);
  }
  return getCourseView({ db, actorId, id });
}

/** Takes the course out of the archive, as a draft or unpublished: never straight to published. */
export async function restoreCourse(options: ChangeCourseStatusOptions) {
  const { input, ...context } = options;
  const { db, actorId, requestId, now } = context;
  const { id, expectedVersion } = input;
  await requireAtVersion({ db, actorId, id, expectedVersion, archived: true });
  try {
    await runBatch({
      db,
      steps: [
        { statement: restoreArchivedCourseStatement({ db, id, ownerId: actorId, expectedVersion, now }), expectRows: 1 },
        { statement: auditEventStatement({ db, actorId, action: "course.restore", targetType: "course", targetId: id, requestId, now }) },
        { statement: followLiveVersionStatement({ db, courseId: id, fromVersion: expectedVersion }) },
      ],
    });
  } catch (error) {
    if (!isBatchGuardError(error)) throw error;
    throw versionConflictError((await requireAtVersion({ db, actorId, id, archived: true })).version);
  }
  return getCourseView({ db, actorId, id });
}

interface RequireAtVersionOptions {
  db: Db;
  actorId: string;
  id: string;
  /** Whether the change needs an archived course (restore) or one that isn't (archive). */
  archived: boolean;
  /** Left out after a failed guard, to read the version there is now. */
  expectedVersion?: number;
}

async function requireAtVersion(options: RequireAtVersionOptions) {
  const { db, actorId, id, archived, expectedVersion } = options;
  const course = await findCourse({ db, id, ownerId: actorId });
  if (!course) throw courseNotFoundError();
  if ((course.archivedAt !== null) !== archived) {
    throw invalidCourseStateError(archived ? "The course isn't archived" : "The course is already archived");
  }
  if (expectedVersion !== undefined && course.version !== expectedVersion) throw versionConflictError(course.version);
  return course;
}

interface CourseDeleteOptions {
  db: Db;
  actorId: string;
  requestId: string | null;
  now: number;
  course: CourseRow;
}

/**
 * What deleting one course takes: the course (its content, open update and reports cascade), the audit row, and the R2
 * deletes of every file it and its open update use.
 */
async function courseDeleteSteps(options: CourseDeleteOptions) {
  const { db, actorId, requestId, now, course } = options;
  const { id, version: expectedVersion } = course;
  const [update, liveFiles, updateFiles] = await Promise.all([
    findCourseUpdate({ db, courseId: id }),
    listLessonFilesOfCourse({ db, target: LIVE_CONTENT, courseId: id }),
    listLessonFilesOfCourse({ db, target: UPDATE_CONTENT, courseId: id }),
  ]);
  // Nothing can change these between here and the batch: an edit moves a draft's version, and an archived course takes none.
  const updateTrees = updateFiles
    .filter((lesson) => lesson.documentBody !== null)
    .map((lesson) => documentTreeKey({ lessonId: lesson.id, version: lesson.version, updateId: update?.id }));
  const r2 = r2DeleteSteps({
    db,
    keys: [course.coverKey, update?.coverKey, ...liveFiles.flatMap(lessonFileKeys), ...updateFiles.flatMap(lessonUploadKeys), ...updateTrees],
    now,
  });
  const steps: BatchStep[] = [
    { statement: deleteCourseStatement({ db, id, ownerId: actorId, expectedVersion }), expectRows: 1 },
    { statement: auditEventStatement({ db, actorId, action: "course.delete", targetType: "course", targetId: id, requestId, now }) },
    ...r2.steps,
  ];
  return { ids: r2.ids, steps };
}

/**
 * What deleting an author's account takes from their courses (M27, decision 0067): their drafts, archived ones too, go in
 * the caller's batch, the same way as one deleted by hand. A course that has left draft blocks it, archived or not:
 * learners may be in it, so it needs its owner. One that nobody started can be archived and deleted first.
 */
export async function accountCourseDeletion(options: Omit<CourseDeleteOptions, "course">) {
  const { db, actorId } = options;
  const owned = await listCourseRows({ db, ownerId: actorId });
  if (owned.some((course) => course.status !== "draft")) return { blocked: true as const };
  const deletes = await Promise.all(owned.map((course) => courseDeleteSteps({ ...options, course })));
  return { blocked: false as const, steps: deletes.flatMap((item) => item.steps), ids: deletes.flatMap((item) => item.ids) };
}

export interface DeleteCourseOptions extends AuthorContext {
  input: CourseVersionInput;
}

/** Why this course can't be deleted in its state, before any learner is looked at. */
function deleteRefusal(course: CourseRow) {
  if (course.takenDownAt !== null) return courseTakenDownError();
  return course.status === "draft" || course.archivedAt !== null ? undefined : courseNotDeletableError();
}

/**
 * Deletes a draft or an archived course for good (decision 0086) and queues its files for deletion from R2. 409
 * INVALID_STATE for any other course, COURSE_TAKEN_DOWN while the admin holds it down (they may still need it), and
 * COURSE_HAS_LEARNERS from the restrict keys: they are part of the delete itself, so a learner who starts at the same
 * moment makes it fail.
 */
export async function deleteCourse(options: DeleteCourseOptions) {
  const { db, actorId, requestId, now, afterCommit, input } = options;
  const { id, expectedVersion } = input;
  const course = await findCourse({ db, id, ownerId: actorId });
  if (!course) throw courseNotFoundError();
  const refusal = deleteRefusal(course);
  if (refusal) throw refusal;
  if (course.version !== expectedVersion) throw versionConflictError(course.version);

  const { steps, ids } = await courseDeleteSteps({ db, actorId, requestId, now, course });
  try {
    await runBatch({ db, steps });
  } catch (error) {
    if (isForeignKeyViolation(error)) throw courseHasLearnersError();
    if (!isBatchGuardError(error)) throw error;
    const latest = await findCourse({ db, id, ownerId: actorId });
    if (!latest) throw courseNotFoundError();
    throw deleteRefusal(latest) ?? versionConflictError(latest.version);
  }
  afterCommit(ids);
  return { ok: true as const };
}

export interface CourseHasLearnersOptions {
  db: Db;
  actorId: string;
  id: string;
  /** Learners who ever started the course (the progress feature's count; passed in, as for a review). */
  countLearners: (options: { db: Db; courseId: string }) => Promise<number>;
}

/** Whether a learner ever started the course, so the page can say why it can't be deleted. Only a hint: the delete decides. */
export async function courseHasLearners(options: CourseHasLearnersOptions) {
  const { db, actorId, id, countLearners } = options;
  if (!(await findCourse({ db, id, ownerId: actorId }))) throw courseNotFoundError();
  return { hasLearners: (await countLearners({ db, courseId: id })) > 0 };
}

export interface UploadCoverOptions extends AuthorContext {
  files: FileStore;
  input: CourseCoverInput;
}

/**
 * Stores a new cover (PNG, JPEG or WebP by its bytes) and queues the old one for deletion. Inside an update (M23) the
 * cover is the update's, and nothing is deleted until publish or discard.
 */
export async function uploadCourseCover(options: UploadCoverOptions) {
  const { files, input, ...context } = options;
  const { db, actorId, now, requestId } = context;
  const { id, expectedVersion, file } = input;
  const target = await editTargetOf({ db, actorId, courseId: id });
  const course = target.course;
  if (!target.update && course.version !== expectedVersion) throw versionConflictError(course.version);
  if (target.update && target.update.version !== expectedVersion) throw versionConflictError(target.update.version);

  const { bytes, kind } = await readUpload({ file, read: readPicture });
  const key = fileKey({ folder: "cover", ownerId: id, fileId: newId(), kind });
  const metadata = { bytes: bytes.byteLength, type: kind.extension };
  if (target.update) {
    await withStoredFile({
      files, key, bytes, kind, requestId,
      write: () => saveUpdateDetails({ ...context, target, expectedVersion, changes: { coverKey: key }, action: "course.cover.upload", metadata }),
    });
    return getCourseView({ db, actorId, id });
  }
  const r2 = r2DeleteSteps({ db, keys: [course.coverKey], now });
  await withStoredFile({
    files,
    key,
    bytes,
    kind,
    requestId,
    write: () => saveCourseChanges({
      ...context,
      id,
      expectedVersion,
      changes: { coverKey: key },
      action: "course.cover.upload",
      metadata,
      extraSteps: r2.steps,
    }),
  });
  context.afterCommit(r2.ids);
  return getCourseView({ db, actorId, id });
}

export interface RemoveCoverOptions extends AuthorContext {
  input: CourseVersionInput;
}

export async function removeCourseCover(options: RemoveCoverOptions) {
  const { input, ...context } = options;
  const { db, actorId, now } = context;
  const { id, expectedVersion } = input;
  const target = await editTargetOf({ db, actorId, courseId: id });
  if (target.update) {
    if (target.update.version !== expectedVersion) throw versionConflictError(target.update.version);
    if (target.update.coverKey === null) return getCourseView({ db, actorId, id });
    await saveUpdateDetails({ ...context, target, expectedVersion, changes: { coverKey: null }, action: "course.cover.remove" });
    return getCourseView({ db, actorId, id });
  }
  const course = target.course;
  if (course.version !== expectedVersion) throw versionConflictError(course.version);
  if (course.coverKey === null) return getCourseView({ db, actorId, id });

  const r2 = r2DeleteSteps({ db, keys: [course.coverKey], now });
  await saveCourseChanges({
    ...context,
    id,
    expectedVersion,
    changes: { coverKey: null },
    action: "course.cover.remove",
    extraSteps: r2.steps,
  });
  context.afterCommit(r2.ids);
  return getCourseView({ db, actorId, id });
}
