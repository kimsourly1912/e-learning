import type {
  LessonCreateInput,
  LessonImageInput,
  LessonMoveInput,
  LessonPdfInput,
  LessonReorderInput,
  LessonUpdateInput,
  LessonVersionInput,
} from "#shared/contracts/lesson";
import { auditEventStatement } from "#server/features/audit";
import type { AuditMetadata } from "#server/features/audit";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { BatchStep } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { isForeignKeyViolation } from "#server/utils/db-errors";
import type { FileStore } from "#server/utils/file-store";
import { newId } from "#server/utils/ids";
import {
  lessonFieldsDontFitError,
  lessonNotFoundError,
  sectionNotFoundError,
  staleOrderError,
  versionConflictError,
} from "./courses.errors";
import { toLessonView } from "./courses.mappers";
import { getCourseView } from "./courses.service";
import type { AuthorContext } from "./courses.types";
import { EMPTY_DOCUMENT, sanitizeDocument, storedDocumentImageKeys } from "./document.rules";
import { fileKey, fileUrl, sniffImage, sniffPdf } from "./files.rules";
import { r2DeleteSteps, readUpload, requireStoredImages, withStoredFile } from "./files.service";
import {
  deleteLessonStatement,
  findLesson,
  insertLessonStatement,
  listLiveLessonIdsOfSection,
  setLessonOrderStatement,
  softRemoveLessonStatement,
  updateLessonStatement,
} from "./lessons.repository";
import type { LessonChanges, LessonRow } from "./lessons.repository";
import { sameIds } from "./order.rules";
import { softRemoveQuestionsOfLessonStatement } from "./questions.repository";
import { findSection, touchLiveSectionStatement, updateSectionStatement } from "./sections.repository";

/** A live lesson, or 404 LESSON_NOT_FOUND (also for a removed one). */
async function requireLiveLesson(db: Db, id: string): Promise<LessonRow> {
  const lesson = await findLesson({ db, id });
  if (!lesson || lesson.removedAt !== null) throw lessonNotFoundError();
  return lesson;
}

async function requireLiveSection(db: Db, id: string) {
  const section = await findSection({ db, id });
  if (!section || section.removedAt !== null) throw sectionNotFoundError();
  return section;
}

async function lessonConflictOrMissing(db: Db, id: string) {
  const lesson = await findLesson({ db, id });
  if (!lesson || lesson.removedAt !== null) return lessonNotFoundError();
  return versionConflictError(lesson.version);
}

function auditLesson(context: AuthorContext, options: { action: string; lessonId: string; metadata?: AuditMetadata }) {
  const { db, actorId, requestId, now } = context;
  const { action, lessonId, metadata } = options;
  return auditEventStatement({ db, actorId, action, targetType: "lesson", targetId: lessonId, metadata, requestId, now });
}

export async function getLesson(options: { db: Db; id: string }) {
  const { db, id } = options;
  return toLessonView(await requireLiveLesson(db, id));
}

export interface CreateLessonOptions extends AuthorContext {
  input: LessonCreateInput;
}

/**
 * Adds a lesson at the end of a live section. The section's live check runs inside the batch (a guarded touch of
 * the section), and the two-column key refuses a section of another course.
 */
export async function createLesson(options: CreateLessonOptions) {
  const { input, ...context } = options;
  const { db, now } = context;
  const section = await requireLiveSection(db, input.sectionId);
  const id = newId();

  try {
    await runBatch({
      db,
      steps: [
        { statement: touchLiveSectionStatement({ db, id: section.id, courseId: section.courseId, now }), expectRows: 1 },
        {
          statement: insertLessonStatement({
            db,
            id,
            courseId: section.courseId,
            sectionId: section.id,
            type: input.type,
            title: input.title,
            durationSeconds: input.durationSeconds,
            videoSource: input.type === "video" ? input.video.source : null,
            videoRef: input.type === "video" ? input.video.ref : null,
            documentBody: input.type === "document" ? JSON.stringify(EMPTY_DOCUMENT) : null,
            now,
          }),
        },
        { statement: auditLesson(context, { action: "lesson.create", lessonId: id, metadata: { sectionId: section.id, type: input.type } }) },
      ],
    });
  } catch (error) {
    if (isBatchGuardError(error)) throw sectionNotFoundError();
    throw error;
  }
  return getLesson({ db, id });
}

interface SaveLessonOptions extends AuthorContext {
  lesson: LessonRow;
  expectedVersion: number;
  changes: LessonChanges;
  action: string;
  metadata?: AuditMetadata;
  extraSteps?: BatchStep[];
}

/** One guarded update of a live lesson plus its audit row (and any outbox steps), in one batch. */
async function saveLessonChanges(options: SaveLessonOptions) {
  const { lesson, expectedVersion, changes, action, metadata, extraSteps = [], ...context } = options;
  const { db, now } = context;
  try {
    await runBatch({
      db,
      steps: [
        { statement: updateLessonStatement({ db, id: lesson.id, expectedVersion, changes, now }), expectRows: 1 },
        { statement: auditLesson(context, { action, lessonId: lesson.id, metadata }) },
        ...extraSteps,
      ],
    });
  } catch (error) {
    if (isBatchGuardError(error)) throw await lessonConflictOrMissing(db, lesson.id);
    throw error;
  }
}

export interface UpdateLessonOptions extends AuthorContext {
  /** Checks that images a document save adds are still stored (M13: the daily job removes unsaved ones). */
  files: FileStore;
  input: LessonUpdateInput;
}

/**
 * Saves a lesson's title, length and its type's own content: a video's host and id, or a document's body
 * (sanitized here before it is saved, decision 0017). Fields of another type are refused. Progress points at the
 * lesson id, so fixing text or swapping a video keeps every learner's progress (spec). Images that the old body
 * showed and the new one doesn't are queued for deletion from R2 in the same batch, so they stop being served.
 * Images it adds must still be stored (409 IMAGE_MISSING otherwise; the daily job removes uploads unsaved for 7 days).
 */
export async function updateLesson(options: UpdateLessonOptions) {
  const { input, files, ...context } = options;
  const { db, now, afterCommit } = context;
  const lesson = await requireLiveLesson(db, input.id);
  if (lesson.version !== input.expectedVersion) throw versionConflictError(lesson.version);
  if (input.video !== undefined && lesson.type !== "video") throw lessonFieldsDontFitError();
  if (input.documentBody !== undefined && lesson.type !== "document") throw lessonFieldsDontFitError();

  const changes: LessonChanges = { title: input.title, durationSeconds: input.durationSeconds };
  if (input.video) {
    changes.videoSource = input.video.source;
    changes.videoRef = input.video.ref;
  }
  let removedImages: string[] = [];
  if (input.documentBody !== undefined) {
    changes.documentBody = JSON.stringify(sanitizeDocument({ input: input.documentBody, lessonId: lesson.id }));
    const savedKeys = storedDocumentImageKeys(changes.documentBody);
    const oldKeys = storedDocumentImageKeys(lesson.documentBody);
    const kept = new Set(savedKeys);
    removedImages = oldKeys.filter((key) => !kept.has(key));
    const shown = new Set(oldKeys);
    await requireStoredImages({ files, keys: savedKeys.filter((key) => !shown.has(key)) });
  }

  const r2 = r2DeleteSteps({ db, keys: removedImages, now });
  await saveLessonChanges({
    ...context,
    lesson,
    expectedVersion: input.expectedVersion,
    changes,
    action: "lesson.update",
    extraSteps: r2.steps,
  });
  afterCommit(r2.ids);
  return getLesson({ db, id: lesson.id });
}

export interface MoveLessonOptions extends AuthorContext {
  input: LessonMoveInput;
}

/** Moves a lesson to the end of another live section of the same course. */
export async function moveLesson(options: MoveLessonOptions) {
  const { input, ...context } = options;
  const { db, now } = context;
  const lesson = await requireLiveLesson(db, input.id);
  if (lesson.version !== input.expectedVersion) throw versionConflictError(lesson.version);
  const target = await requireLiveSection(db, input.sectionId);
  if (target.courseId !== lesson.courseId) throw sectionNotFoundError();
  if (target.id === lesson.sectionId) return getCourseView({ db, id: lesson.courseId });

  try {
    await runBatch({
      db,
      steps: [
        { statement: touchLiveSectionStatement({ db, id: target.id, courseId: lesson.courseId, now }), expectRows: 1 },
        {
          statement: updateLessonStatement({ db, id: lesson.id, expectedVersion: input.expectedVersion, changes: { moveToSectionId: target.id }, now }),
          expectRows: 1,
        },
        { statement: auditLesson(context, { action: "lesson.move", lessonId: lesson.id, metadata: { from: lesson.sectionId, to: target.id } }) },
      ],
    });
  } catch (error) {
    if (!isBatchGuardError(error)) throw error;
    await requireLiveSection(db, target.id);
    throw await lessonConflictOrMissing(db, lesson.id);
  }
  return getCourseView({ db, id: lesson.courseId });
}

export interface ReorderLessonsOptions extends AuthorContext {
  input: LessonReorderInput;
}

/**
 * Puts a section's lessons in the given order. The list must be exactly the section's live lessons, and the
 * section version must match (it covers the lesson order): otherwise 409, and the author reloads.
 */
export async function reorderLessons(options: ReorderLessonsOptions) {
  const { input, ...context } = options;
  const { db, now } = context;
  const { sectionId, expectedVersion, lessonIds } = input;
  const section = await requireLiveSection(db, sectionId);
  if (section.version !== expectedVersion) throw versionConflictError(section.version);
  const live = await listLiveLessonIdsOfSection({ db, sectionId });
  if (!sameIds(live.map((lesson) => lesson.id), lessonIds)) throw staleOrderError();

  try {
    await runBatch({
      db,
      steps: [
        { statement: updateSectionStatement({ db, id: sectionId, expectedVersion, now }), expectRows: 1 },
        ...lessonIds.map((id, sortOrder) => ({ statement: setLessonOrderStatement({ db, id, sectionId, sortOrder }), expectRows: 1 })),
        {
          statement: auditEventStatement({
            db: context.db,
            actorId: context.actorId,
            action: "lesson.reorder",
            targetType: "section",
            targetId: sectionId,
            metadata: { lessons: lessonIds.length },
            requestId: context.requestId,
            now,
          }),
        },
      ],
    });
  } catch (error) {
    if (isBatchGuardError(error)) throw staleOrderError();
    throw error;
  }
  return getCourseView({ db, id: section.courseId });
}

export interface RemoveLessonOptions extends AuthorContext {
  input: LessonVersionInput;
}

/**
 * Removes a lesson. While nothing refers to it, it is deleted with its quiz questions and its files are queued for
 * deletion from R2. Once learner rows point at it (from M8), the restrict key refuses the delete and the lesson and
 * its questions are soft-removed instead (removed_at): it leaves the finish rule and learners keep their points
 * (decision 0016).
 */
export async function removeLesson(options: RemoveLessonOptions) {
  const { input, ...context } = options;
  const { db, now, afterCommit } = context;
  const { id, expectedVersion } = input;
  const lesson = await requireLiveLesson(db, id);
  if (lesson.version !== expectedVersion) throw versionConflictError(lesson.version);

  const r2 = r2DeleteSteps({ db, keys: [lesson.pdfKey, ...storedDocumentImageKeys(lesson.documentBody)], now });
  try {
    await runBatch({
      db,
      steps: [
        { statement: deleteLessonStatement({ db, id, expectedVersion }), expectRows: 1 },
        { statement: auditLesson(context, { action: "lesson.remove", lessonId: id, metadata: { mode: "deleted" } }) },
        ...r2.steps,
      ],
    });
    afterCommit(r2.ids);
  } catch (error) {
    if (isBatchGuardError(error)) throw await lessonConflictOrMissing(db, id);
    if (!isForeignKeyViolation(error)) throw error;
    try {
      await runBatch({
        db,
        steps: [
          { statement: softRemoveLessonStatement({ db, id, expectedVersion, now }), expectRows: 1 },
          { statement: softRemoveQuestionsOfLessonStatement({ db, lessonId: id, now }) },
          { statement: auditLesson(context, { action: "lesson.remove", lessonId: id, metadata: { mode: "removed" } }) },
        ],
      });
    } catch (softError) {
      if (isBatchGuardError(softError)) throw await lessonConflictOrMissing(db, id);
      throw softError;
    }
  }
  return getCourseView({ db, id: lesson.courseId });
}

export interface UploadLessonPdfOptions extends AuthorContext {
  files: FileStore;
  input: LessonPdfInput;
}

/** Attaches a PDF (checked by its bytes) to a document lesson, and queues the old one for deletion. */
export async function uploadLessonPdf(options: UploadLessonPdfOptions) {
  const { files, input, ...context } = options;
  const { db, now, requestId } = context;
  const lesson = await requireLiveLesson(db, input.id);
  if (lesson.type !== "document") throw lessonFieldsDontFitError();
  if (lesson.version !== input.expectedVersion) throw versionConflictError(lesson.version);

  const { bytes, kind } = await readUpload({ file: input.file, sniff: sniffPdf });
  const key = fileKey({ folder: "lessonPdf", ownerId: lesson.id, fileId: newId(), kind });
  const r2 = r2DeleteSteps({ db, keys: [lesson.pdfKey], now });
  await withStoredFile({
    files,
    key,
    bytes,
    kind,
    requestId,
    write: () => saveLessonChanges({
      ...context,
      lesson,
      expectedVersion: input.expectedVersion,
      changes: { pdfKey: key },
      action: "lesson.pdf.upload",
      metadata: { bytes: bytes.byteLength },
      extraSteps: r2.steps,
    }),
  });
  context.afterCommit(r2.ids);
  return getLesson({ db, id: lesson.id });
}

export interface RemoveLessonPdfOptions extends AuthorContext {
  input: LessonVersionInput;
}

export async function removeLessonPdf(options: RemoveLessonPdfOptions) {
  const { input, ...context } = options;
  const { db, now } = context;
  const lesson = await requireLiveLesson(db, input.id);
  if (lesson.version !== input.expectedVersion) throw versionConflictError(lesson.version);
  if (lesson.pdfKey === null) return toLessonView(lesson);

  const r2 = r2DeleteSteps({ db, keys: [lesson.pdfKey], now });
  await saveLessonChanges({
    ...context,
    lesson,
    expectedVersion: input.expectedVersion,
    changes: { pdfKey: null },
    action: "lesson.pdf.remove",
    extraSteps: r2.steps,
  });
  context.afterCommit(r2.ids);
  return getLesson({ db, id: lesson.id });
}

export interface UploadLessonImageOptions extends AuthorContext {
  files: FileStore;
  input: LessonImageInput;
}

/**
 * Stores an image for a document lesson and returns its URL for the editor. The lesson row doesn't change until
 * the author saves the document; an image left out of the saved document stays unused in R2 (current-state.md).
 */
export async function uploadLessonImage(options: UploadLessonImageOptions) {
  const { files, input, ...context } = options;
  const { db, requestId } = context;
  const lesson = await requireLiveLesson(db, input.id);
  if (lesson.type !== "document") throw lessonFieldsDontFitError();

  const { bytes, kind } = await readUpload({ file: input.file, sniff: sniffImage });
  const key = fileKey({ folder: "lessonImage", ownerId: lesson.id, fileId: newId(), kind });
  await withStoredFile({
    files,
    key,
    bytes,
    kind,
    requestId,
    write: () => runBatch({
      db,
      steps: [{ statement: auditLesson(context, { action: "lesson.image.upload", lessonId: lesson.id, metadata: { bytes: bytes.byteLength, type: kind.extension } }) }],
    }),
  });
  return { src: fileUrl(key) };
}
