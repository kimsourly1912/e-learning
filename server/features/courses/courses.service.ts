import type { CourseCoverInput, CourseCreateInput, CourseUpdateInput, CourseVersionInput } from "#shared/contracts/course";
import { auditEventStatement } from "#server/features/audit";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { BatchStep } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { isForeignKeyViolation, isUniqueViolation } from "#server/utils/db-errors";
import type { FileStore } from "#server/utils/file-store";
import { newId } from "#server/utils/ids";
import {
  categoryNotFoundError,
  categoryRequiredError,
  courseHasLearnersError,
  courseNotDraftError,
  courseNotFoundError,
  slugTakenError,
  versionConflictError,
} from "./courses.errors";
import { toCourseSummaryView, toCourseView } from "./courses.mappers";
import { deleteDraftCourseStatement, findCourse, insertCourseStatement, listCourseRows, updateCourseStatement } from "./courses.repository";
import type { CourseChanges } from "./courses.repository";
import type { AuthorContext } from "./courses.types";
import { storedDocumentImageKeys } from "./document.rules";
import { fileKey, sniffImage } from "./files.rules";
import { r2DeleteSteps, readUpload, withStoredFile } from "./files.service";
import { listLessonFilesOfCourse, listLiveLessonSummaries } from "./lessons.repository";
import { listLiveSections } from "./sections.repository";

export async function listCourses(options: { db: Db }) {
  const { db } = options;
  return (await listCourseRows(db)).map(toCourseSummaryView);
}

/** The course with its live sections and lessons, in order. 404 COURSE_NOT_FOUND if it doesn't exist. */
export async function getCourseView(options: { db: Db; id: string }) {
  const { db, id } = options;
  const course = await findCourse({ db, id });
  if (!course) throw courseNotFoundError();
  const [sections, lessons] = await Promise.all([
    listLiveSections({ db, courseId: id }),
    listLiveLessonSummaries({ db, courseId: id }),
  ]);
  return toCourseView({ course, sections, lessons });
}

/** After a guard failed: tell a missing course from a stale version. */
async function conflictOrMissing(db: Db, id: string) {
  const course = await findCourse({ db, id });
  return course ? versionConflictError(course.version) : courseNotFoundError();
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
}

/** One guarded update of the course plus its audit row (and any outbox steps), in one batch. */
async function saveCourseChanges(options: SaveCourseChangesOptions) {
  const { db, actorId, requestId, now, id, expectedVersion, changes, action, metadata, extraSteps = [] } = options;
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
    if (isBatchGuardError(error)) throw await conflictOrMissing(db, id);
    // The only foreign key an update of a course can break is its category.
    if (isForeignKeyViolation(error)) throw categoryNotFoundError();
    throw slugError(error) ?? error;
  }
}

export interface UpdateCourseOptions extends AuthorContext {
  input: CourseUpdateInput;
}

/**
 * Saves the course's details. Sends the version it loaded: a stale one gets 409 VERSION_CONFLICT. A published
 * course must keep a category: the table check refuses clearing it, and the service refuses first with a clear
 * message.
 */
export async function updateCourse(options: UpdateCourseOptions) {
  const { input, ...context } = options;
  const { id, expectedVersion, title, slug, summary, description, categoryId } = input;
  const current = await findCourse({ db: context.db, id });
  if (!current) throw courseNotFoundError();
  if (current.version !== expectedVersion) throw versionConflictError(current.version);
  if (current.status !== "draft" && categoryId === null) throw categoryRequiredError();

  await saveCourseChanges({
    ...context,
    id,
    expectedVersion,
    changes: { title, slug, summary, description, categoryId },
    action: "course.update",
  });
  return getCourseView({ db: context.db, id });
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
  const keys = [course.coverKey, ...lessonFiles.flatMap((lesson) => [lesson.pdfKey, ...storedDocumentImageKeys(lesson.documentBody)])];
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
