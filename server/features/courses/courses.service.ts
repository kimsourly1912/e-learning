import type { CourseCoverInput, CourseCreateInput, CourseUpdateInput, CourseVersionInput } from "#shared/contracts/course";
import { auditEventStatement } from "#server/features/audit";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { BatchStep } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { isForeignKeyViolation, isTriggerAbort, isUniqueViolation } from "#server/utils/db-errors";
import type { FileStore } from "#server/utils/file-store";
import { newId } from "#server/utils/ids";
import {
  categoryNotFoundError,
  categoryRequiredError,
  courseHasLearnersError,
  courseNotDraftError,
  courseNotFoundError,
  courseNotReadyError,
  examPoolTooSmallError,
  invalidCourseStateError,
  slugLockedError,
  slugTakenError,
  versionConflictError,
} from "./courses.errors";
import { toCourseSummaryView, toCourseView } from "./courses.mappers";
import {
  deleteDraftCourseStatement,
  findCourse,
  insertCourseStatement,
  listCourseRows,
  publishCourseStatement,
  unpublishCourseStatement,
  updateCourseStatement,
} from "./courses.repository";
import type { CourseChanges, CourseRow } from "./courses.repository";
import type { AuthorContext } from "./courses.types";
import { lessonFileKeys } from "./document.rules";
import { fileKey, sniffImage } from "./files.rules";
import { r2DeleteSteps, readUpload, withStoredFile } from "./files.service";
import { listLessonFilesOfCourse, listLiveLessonSummaries, lockLessonSlugsOfCourseStatement } from "./lessons.repository";
import { canPublish, canUnpublish, isSlugLocked, publishProblems } from "./publish.rules";
import { countLiveExamPool, countLiveQuestionsByLesson } from "./questions.repository";
import { listLiveSections } from "./sections.repository";
import { examPoolMinimum } from "#shared/questions";

export async function listCourses(options: { db: Db }) {
  const { db } = options;
  return (await listCourseRows(db)).map(toCourseSummaryView);
}

async function buildCourseView(db: Db, course: CourseRow) {
  const courseId = course.id;
  const [sections, lessons, counts, examPoolSize] = await Promise.all([
    listLiveSections({ db, courseId }),
    listLiveLessonSummaries({ db, courseId }),
    countLiveQuestionsByLesson({ db, courseId }),
    countLiveExamPool({ db, courseId }),
  ]);
  const questionCounts = new Map(counts.map((row) => [row.lessonId ?? "", row.count]));
  const problems = publishProblems({
    categoryId: course.categoryId,
    liveLessons: lessons.length,
    quizLessonsWithoutQuestions: lessons.filter((lesson) => lesson.type === "quiz" && !questionCounts.get(lesson.id)).length,
    examPoolSize,
    examQuestionsPerTry: course.examQuestionsPerTry,
  });
  return toCourseView({ course, sections, lessons, questionCounts, examPoolSize, publishProblems: problems });
}

/**
 * The course with its live sections and lessons in order, its exam pool size and what still blocks publishing.
 * 404 COURSE_NOT_FOUND if it doesn't exist.
 */
export async function getCourseView(options: { db: Db; id: string }) {
  const { db, id } = options;
  const course = await findCourse({ db, id });
  if (!course) throw courseNotFoundError();
  return buildCourseView(db, course);
}

function slugError(error: unknown) {
  return isUniqueViolation(error, "courses.slug") ? slugTakenError() : undefined;
}

export interface CreateCourseOptions extends AuthorContext {
  input: CourseCreateInput;
}

/** A new draft course (free, no category yet). */
export async function createCourse(options: CreateCourseOptions) {
  const { db, actorId, requestId, now, input } = options;
  const id = newId();
  try {
    await runBatch({
      db,
      steps: [
        { statement: insertCourseStatement({ db, id, title: input.title, slug: input.slug, now }) },
        { statement: auditEventStatement({ db, actorId, action: "course.create", targetType: "course", targetId: id, requestId, now }) },
      ],
    });
  } catch (error) {
    throw slugError(error) ?? error;
  }
  return getCourseView({ db, id });
}

interface SaveCourseChangesOptions extends AuthorContext {
  id: string;
  expectedVersion: number;
  changes: CourseChanges;
  action: string;
  metadata?: Record<string, string | number | boolean | null>;
  extraSteps?: BatchStep[];
  /** When a guard failed but the version still matches: the error that explains it (or undefined). */
  explainGuardFailure?: () => Promise<Error | undefined>;
}

/** One guarded update of the course plus its audit row (and any outbox steps), in one batch. */
async function saveCourseChanges(options: SaveCourseChangesOptions) {
  const { db, actorId, requestId, now, id, expectedVersion, changes, action, metadata, extraSteps = [], explainGuardFailure } = options;
  try {
    await runBatch({
      db,
      steps: [
        { statement: updateCourseStatement({ db, id, expectedVersion, changes, now }), expectRows: 1 },
        { statement: auditEventStatement({ db, actorId, action, targetType: "course", targetId: id, metadata, requestId, now }) },
        ...extraSteps,
      ],
    });
  } catch (error) {
    if (isBatchGuardError(error)) {
      const latest = await findCourse({ db, id });
      if (!latest) throw courseNotFoundError();
      if (latest.version === expectedVersion) throw (await explainGuardFailure?.()) ?? versionConflictError(latest.version);
      throw versionConflictError(latest.version);
    }
    // The only foreign key an update of a course can break is its category.
    if (isForeignKeyViolation(error)) throw categoryNotFoundError();
    if (isTriggerAbort(error, "COURSE_SLUG_LOCKED")) throw slugLockedError();
    throw slugError(error) ?? error;
  }
}

export interface UpdateCourseOptions extends AuthorContext {
  input: CourseUpdateInput;
}

/**
 * Saves the course's details. Sends the version it loaded: a stale one gets 409 VERSION_CONFLICT. Once a course
 * left draft:
 * - it must keep a category (the table check refuses clearing it; the service refuses first, clearly);
 * - its exam pool must stay at least 2 x questions per try, so a higher number is refused if the pool is too small
 *   (409 EXAM_POOL_TOO_SMALL; also guarded inside the update's SQL).
 * Once it was first published, the slug can't change (409 SLUG_LOCKED; the courses_slug_locked trigger is the final
 * guard, decision 0020).
 */
export async function updateCourse(options: UpdateCourseOptions) {
  const { input, ...context } = options;
  const { db } = context;
  const { id, expectedVersion, title, slug, summary, description, categoryId, examQuestionsPerTry } = input;
  const current = await findCourse({ db, id });
  if (!current) throw courseNotFoundError();
  if (current.version !== expectedVersion) throw versionConflictError(current.version);
  if (current.status !== "draft" && categoryId === null) throw categoryRequiredError();
  if (isSlugLocked(current) && slug !== current.slug) throw slugLockedError();
  const perTry = examQuestionsPerTry ?? current.examQuestionsPerTry;
  const perTryChanged = perTry !== current.examQuestionsPerTry;
  const poolCheck = () => (perTryChanged && current.status !== "draft"
    ? poolTooSmallFor({ db, courseId: id, examQuestionsPerTry: perTry })
    : Promise.resolve(undefined));
  const tooSmall = await poolCheck();
  if (tooSmall) throw tooSmall;

  await saveCourseChanges({
    ...context,
    id,
    expectedVersion,
    changes: { title, slug, summary, description, categoryId, ...(perTryChanged ? { examQuestionsPerTry: perTry } : {}) },
    action: "course.update",
    // The pool may have shrunk (another tab removed questions) between the check and the save.
    explainGuardFailure: poolCheck,
  });
  return getCourseView({ db, id });
}

/** The 409 EXAM_POOL_TOO_SMALL error if the live pool holds fewer than 2 x examQuestionsPerTry questions. */
async function poolTooSmallFor(options: { db: Db; courseId: string; examQuestionsPerTry: number }) {
  const { db, courseId, examQuestionsPerTry } = options;
  const size = await countLiveExamPool({ db, courseId });
  const minimum = examPoolMinimum(examQuestionsPerTry);
  return size < minimum ? examPoolTooSmallError({ size, minimum }) : undefined;
}

export interface ChangeCourseStatusOptions extends AuthorContext {
  input: CourseVersionInput;
}

/**
 * Publishes a draft or unpublished course. The publish rules (a category, a live lesson, questions in every quiz
 * lesson, an exam pool of at least 2 x questions per try) are checked here for a clear 409 COURSE_NOT_READY, and
 * again inside the update's SQL, so a question removed by another tab in between can't slip through. The first
 * publish sets published_at, which also locks the slug (decision 0020); every publish locks the slugs of the course's
 * live lessons that aren't locked yet (decision 0047), in the same batch.
 */
export async function publishCourse(options: ChangeCourseStatusOptions) {
  const { input, ...context } = options;
  const { db, actorId, requestId, now } = context;
  const { id, expectedVersion } = input;
  const course = await findCourse({ db, id });
  if (!course) throw courseNotFoundError();
  if (!canPublish(course.status)) throw invalidCourseStateError("The course is already published");
  if (course.version !== expectedVersion) throw versionConflictError(course.version);
  const before = await buildCourseView(db, course);
  if (before.publishProblems.length > 0) throw courseNotReadyError(before.publishProblems);

  try {
    await runBatch({
      db,
      steps: [
        { statement: publishCourseStatement({ db, id, expectedVersion, now }), expectRows: 1 },
        // Its lessons become public pages now: their addresses must never change again (decision 0047).
        { statement: lockLessonSlugsOfCourseStatement({ db, courseId: id, now }) },
        {
          statement: auditEventStatement({
            db, actorId, action: "course.publish", targetType: "course", targetId: id, metadata: { firstPublish: course.publishedAt === null }, requestId, now,
          }),
        },
      ],
    });
  } catch (error) {
    if (!isBatchGuardError(error)) throw error;
    const latest = await findCourse({ db, id });
    if (!latest) throw courseNotFoundError();
    if (!canPublish(latest.status)) throw invalidCourseStateError("The course is already published");
    if (latest.version !== expectedVersion) throw versionConflictError(latest.version);
    const view = await buildCourseView(db, latest);
    throw courseNotReadyError(view.publishProblems);
  }
  return getCourseView({ db, id });
}

/** Takes a published course out of the catalog. It stays unpublished until published again; never back to draft. */
export async function unpublishCourse(options: ChangeCourseStatusOptions) {
  const { input, ...context } = options;
  const { db, actorId, requestId, now } = context;
  const { id, expectedVersion } = input;
  const course = await findCourse({ db, id });
  if (!course) throw courseNotFoundError();
  if (!canUnpublish(course.status)) throw invalidCourseStateError("Only a published course can be unpublished");
  if (course.version !== expectedVersion) throw versionConflictError(course.version);

  try {
    await runBatch({
      db,
      steps: [
        { statement: unpublishCourseStatement({ db, id, expectedVersion, now }), expectRows: 1 },
        { statement: auditEventStatement({ db, actorId, action: "course.unpublish", targetType: "course", targetId: id, requestId, now }) },
      ],
    });
  } catch (error) {
    if (!isBatchGuardError(error)) throw error;
    const latest = await findCourse({ db, id });
    if (!latest) throw courseNotFoundError();
    if (!canUnpublish(latest.status)) throw invalidCourseStateError("Only a published course can be unpublished");
    throw versionConflictError(latest.version);
  }
  return getCourseView({ db, id });
}

export interface DeleteCourseOptions extends AuthorContext {
  input: CourseVersionInput;
}

/**
 * Deletes a draft course with its sections and lessons (cascade) and queues its files for deletion from R2. A
 * course that isn't a draft gets 409 INVALID_STATE; one with learner history (later milestones) 409
 * COURSE_HAS_LEARNERS from the restrict keys.
 */
export async function deleteCourse(options: DeleteCourseOptions) {
  const { db, actorId, requestId, now, afterCommit, input } = options;
  const { id, expectedVersion } = input;
  const course = await findCourse({ db, id });
  if (!course) throw courseNotFoundError();
  if (course.status !== "draft") throw courseNotDraftError();
  if (course.version !== expectedVersion) throw versionConflictError(course.version);

  const lessonFiles = await listLessonFilesOfCourse({ db, courseId: id });
  const keys = [course.coverKey, ...lessonFiles.flatMap(lessonFileKeys)];
  const r2 = r2DeleteSteps({ db, keys, now });
  try {
    await runBatch({
      db,
      steps: [
        { statement: deleteDraftCourseStatement({ db, id, expectedVersion }), expectRows: 1 },
        { statement: auditEventStatement({ db, actorId, action: "course.delete", targetType: "course", targetId: id, requestId, now }) },
        ...r2.steps,
      ],
    });
  } catch (error) {
    if (isForeignKeyViolation(error)) throw courseHasLearnersError();
    if (!isBatchGuardError(error)) throw error;
    const latest = await findCourse({ db, id });
    if (!latest) throw courseNotFoundError();
    if (latest.status !== "draft") throw courseNotDraftError();
    throw versionConflictError(latest.version);
  }
  afterCommit(r2.ids);
  return { ok: true as const };
}

export interface UploadCoverOptions extends AuthorContext {
  files: FileStore;
  input: CourseCoverInput;
}

/** Stores a new cover (PNG, JPEG or WebP by its bytes) and queues the old one for deletion. */
export async function uploadCourseCover(options: UploadCoverOptions) {
  const { files, input, ...context } = options;
  const { db, now, requestId } = context;
  const { id, expectedVersion, file } = input;
  const course = await findCourse({ db, id });
  if (!course) throw courseNotFoundError();
  if (course.version !== expectedVersion) throw versionConflictError(course.version);

  const { bytes, kind } = await readUpload({ file, sniff: sniffImage });
  const key = fileKey({ folder: "cover", ownerId: id, fileId: newId(), kind });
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
      metadata: { bytes: bytes.byteLength, type: kind.extension },
      extraSteps: r2.steps,
    }),
  });
  context.afterCommit(r2.ids);
  return getCourseView({ db, id });
}

export interface RemoveCoverOptions extends AuthorContext {
  input: CourseVersionInput;
}

export async function removeCourseCover(options: RemoveCoverOptions) {
  const { input, ...context } = options;
  const { db, now } = context;
  const { id, expectedVersion } = input;
  const course = await findCourse({ db, id });
  if (!course) throw courseNotFoundError();
  if (course.version !== expectedVersion) throw versionConflictError(course.version);
  if (course.coverKey === null) return getCourseView({ db, id });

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
  return getCourseView({ db, id });
}
