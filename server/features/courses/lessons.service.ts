import type {
  LessonCreateInput,
  LessonImageInput,
  LessonMoveInput,
  LessonPdfInput,
  LessonPreviewDocumentInput,
  LessonReorderInput,
  LessonUpdateInput,
  LessonVersionInput,
} from "#shared/contracts/lesson";
import { auditEventStatement } from "#server/features/audit";
import type { AuditMetadata } from "#server/features/audit";
import { isBatchGuardError, runBatch } from "#server/utils/batch";
import type { BatchStep } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { isForeignKeyViolation, isTriggerAbort, isUniqueViolation } from "#server/utils/db-errors";
import type { FileStore } from "#server/utils/file-store";
import { newId } from "#server/utils/ids";
import { uniqueSlugFromTitle } from "#shared/courses";
import type { DocumentTree } from "#shared/documents";
import { logError } from "#server/utils/log";
import {
  lessonFieldsDontFitError,
  lessonNotFoundError,
  lessonSlugLockedError,
  lessonSlugTakenError,
  sectionNotFoundError,
  staleOrderError,
  versionConflictError,
} from "./courses.errors";
import { toLessonFile, toLessonView } from "./courses.mappers";
import { getCourseView } from "./courses.service";
import type { AuthorContext } from "./courses.types";
import { documentTreeKey, lessonFileKeys, markdownImageKeys } from "./document.rules";
import { loadDocumentTree, prepareDocument, requireValidDocument, storeDocumentTree } from "./document.service";
import type { PreparedDocument } from "./document.service";
import { fileKey, fileUrl, sniffImage, sniffPdf } from "./files.rules";
import { r2DeleteSteps, readUpload, requireStoredImages, withStoredFile } from "./files.service";
import {
  deleteLessonStatement,
  findLesson,
  insertLessonStatement,
  listLessonSlugsOfCourse,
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

/** The unique slug index and the slug lock trigger, as API errors. Undefined for any other error. */
function slugError(error: unknown) {
  if (isUniqueViolation(error, "lessons.slug")) return lessonSlugTakenError();
  if (isTriggerAbort(error, "LESSON_SLUG_LOCKED")) return lessonSlugLockedError();
  return undefined;
}

/**
 * The old render tree of a document lesson whose version a write bumps: deleted once the write commits (the tree is
 * keyed by version, so it would never be read again).
 */
function oldTreeKeys(lesson: LessonRow) {
  return lesson.type === "document" ? [documentTreeKey({ lessonId: lesson.id, version: lesson.version })] : [];
}

/**
 * The render tree of a document lesson at its current version, read before a write that bumps the version without
 * changing the Markdown (title, slug, PDF, move). Stored again under the new version after the commit
 * (`keepTree`), so the first learner doesn't pay the highlight (270 to 680 ms). Never fails the write: a tree that
 * can't be read or rebuilt is only rebuilt on the first read.
 */
async function treeBeforeWrite(options: { files: FileStore; lesson: LessonRow; requestId?: string }) {
  const { files, lesson, requestId } = options;
  if (lesson.type !== "document") return undefined;
  try {
    return await loadDocumentTree({ files, lessonId: lesson.id, version: lesson.version, markdown: lesson.documentBody ?? "", persist: false, requestId });
  } catch (error) {
    logError("document tree carry-over failed", error, { requestId, lessonId: lesson.id });
    return undefined;
  }
}

async function keepTree(options: { files: FileStore; lesson: LessonRow; tree: DocumentTree | undefined; requestId?: string }) {
  const { files, lesson, tree, requestId } = options;
  if (tree) await storeDocumentTree({ files, lessonId: lesson.id, version: lesson.version + 1, tree, requestId });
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
  const taken = new Set((await listLessonSlugsOfCourse({ db, courseId: section.courseId })).map((row) => row.slug));
  const slug = uniqueSlugFromTitle({ title: input.title, taken });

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
            slug,
            durationSeconds: input.durationSeconds,
            videoSource: input.type === "video" ? input.video.source : null,
            videoRef: input.type === "video" ? input.video.ref : null,
            documentBody: input.type === "document" ? "" : null,
            now,
          }),
        },
        { statement: auditLesson(context, { action: "lesson.create", lessonId: id, metadata: { sectionId: section.id, type: input.type } }) },
      ],
    });
  } catch (error) {
    if (isBatchGuardError(error)) throw sectionNotFoundError();
    throw slugError(error) ?? error; // Another author tab took the same slug in between.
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
    throw slugError(error) ?? error;
  }
}

export interface UpdateLessonOptions extends AuthorContext {
  /** Checks that images a document save adds are still stored (M13: the daily job removes unsaved ones). */
  files: FileStore;
  input: LessonUpdateInput;
}

/**
 * Saves a lesson's title, length, slug, description and its type's own content: a video's host and id, or a
 * document's Markdown. The Markdown is checked against the allowlist (decision 0046): anything not allowed refuses the
 * save with 400 DOCUMENT_INVALID listing every problem; the stored text is the canonical form (`#` becomes `##`).
 * Fields of another type are refused. A slug locked by the lesson's first public view can't change (409 SLUG_LOCKED,
 * the trigger is the final guard); one another lesson of the course has is 409 SLUG_TAKEN. Progress points at the
 * lesson id, so fixing text or swapping a video keeps every learner's progress (spec). Images the old body showed and
 * the new one doesn't, and the old version's render tree, are queued for deletion from R2 in the same batch. Images it
 * adds must still be stored (409 IMAGE_MISSING otherwise). The new tree is stored after the commit.
 */
export async function updateLesson(options: UpdateLessonOptions) {
  const { input, files, ...context } = options;
  const { db, now, afterCommit, requestId } = context;
  const lesson = await requireLiveLesson(db, input.id);
  if (lesson.version !== input.expectedVersion) throw versionConflictError(lesson.version);
  if (input.video !== undefined && lesson.type !== "video") throw lessonFieldsDontFitError();
  if (input.documentBody !== undefined && lesson.type !== "document") throw lessonFieldsDontFitError();
  if (input.slug !== undefined && input.slug !== lesson.slug && lesson.slugLockedAt !== null) throw lessonSlugLockedError();

  const changes: LessonChanges = { title: input.title, durationSeconds: input.durationSeconds };
  if (input.slug !== undefined) changes.slug = input.slug;
  if (input.description !== undefined) changes.description = input.description;
  if (input.video) {
    changes.videoSource = input.video.source;
    changes.videoRef = input.video.ref;
  }
  let removedImages: string[] = [];
  let document: PreparedDocument | undefined;
  if (input.documentBody !== undefined) {
    document = await requireValidDocument({ markdown: input.documentBody, lessonId: lesson.id });
    changes.documentBody = document.markdown;
    const savedKeys = markdownImageKeys({ lessonId: lesson.id, markdown: document.markdown });
    const oldKeys = markdownImageKeys({ lessonId: lesson.id, markdown: lesson.documentBody });
    const kept = new Set(savedKeys);
    removedImages = oldKeys.filter((key) => !kept.has(key));
    const shown = new Set(oldKeys);
    await requireStoredImages({ files, keys: savedKeys.filter((key) => !shown.has(key)) });
  }

  const carried = document ? undefined : await treeBeforeWrite({ files, lesson, requestId });
  const r2 = r2DeleteSteps({ db, keys: [...removedImages, ...oldTreeKeys(lesson)], now });
  await saveLessonChanges({
    ...context,
    lesson,
    expectedVersion: input.expectedVersion,
    changes,
    action: "lesson.update",
    extraSteps: r2.steps,
  });
  afterCommit(r2.ids);
  if (document) await storeDocumentTree({ files, lessonId: lesson.id, version: input.expectedVersion + 1, tree: document.tree, requestId });
  else await keepTree({ files, lesson, tree: carried, requestId });
  return getLesson({ db, id: lesson.id });
}

export interface PreviewLessonDocumentOptions {
  db: Db;
  input: LessonPreviewDocumentInput;
}

/**
 * The author's preview: unsaved Markdown checked and rendered exactly as a save would, with every problem listed
 * (refused parts left out of the tree). Stores nothing; images are checked against this lesson's uploads.
 */
export async function previewLessonDocument(options: PreviewLessonDocumentOptions) {
  const { db, input } = options;
  const lesson = await requireLiveLesson(db, input.id);
  if (lesson.type !== "document") throw lessonFieldsDontFitError();
  const { tree, problems } = await prepareDocument({ markdown: input.documentBody, lessonId: lesson.id });
  return { tree, problems };
}

/**
 * A document lesson as a lesson file, for Export .md (M18). Stores nothing. A video or quiz lesson has no file:
 * 404 LESSON_NOT_FOUND, as for a missing one.
 */
export async function exportLessonDocument(options: { db: Db; id: string }) {
  const { db, id } = options;
  const lesson = await requireLiveLesson(db, id);
  if (lesson.type !== "document") throw lessonNotFoundError();
  return toLessonFile(lesson);
}

export interface MoveLessonOptions extends AuthorContext {
  files: FileStore;
  input: LessonMoveInput;
}

/** Moves a lesson to the end of another live section of the same course. */
export async function moveLesson(options: MoveLessonOptions) {
  const { input, files, ...context } = options;
  const { db, now, requestId } = context;
  const lesson = await requireLiveLesson(db, input.id);
  if (lesson.version !== input.expectedVersion) throw versionConflictError(lesson.version);
  const target = await requireLiveSection(db, input.sectionId);
  if (target.courseId !== lesson.courseId) throw sectionNotFoundError();
  if (target.id === lesson.sectionId) return getCourseView({ db, id: lesson.courseId });

  const carried = await treeBeforeWrite({ files, lesson, requestId });
  const r2 = r2DeleteSteps({ db, keys: oldTreeKeys(lesson), now });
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
        ...r2.steps,
      ],
    });
  } catch (error) {
    if (!isBatchGuardError(error)) throw error;
    await requireLiveSection(db, target.id);
    throw await lessonConflictOrMissing(db, lesson.id);
  }
  context.afterCommit(r2.ids);
  await keepTree({ files, lesson, tree: carried, requestId });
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

  const r2 = r2DeleteSteps({ db, keys: lessonFileKeys(lesson), now });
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
    // Removed lessons keep their files (learners' history may point at them), but not the render tree of a version
    // that will never be read again.
    const trees = r2DeleteSteps({ db, keys: oldTreeKeys(lesson), now });
    try {
      await runBatch({
        db,
        steps: [
          { statement: softRemoveLessonStatement({ db, id, expectedVersion, now }), expectRows: 1 },
          { statement: softRemoveQuestionsOfLessonStatement({ db, lessonId: id, now }) },
          { statement: auditLesson(context, { action: "lesson.remove", lessonId: id, metadata: { mode: "removed" } }) },
          ...trees.steps,
        ],
      });
      afterCommit(trees.ids);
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
  const carried = await treeBeforeWrite({ files, lesson, requestId });
  const r2 = r2DeleteSteps({ db, keys: [lesson.pdfKey, ...oldTreeKeys(lesson)], now });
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
  await keepTree({ files, lesson, tree: carried, requestId });
  return getLesson({ db, id: lesson.id });
}

export interface RemoveLessonPdfOptions extends AuthorContext {
  files: FileStore;
  input: LessonVersionInput;
}

export async function removeLessonPdf(options: RemoveLessonPdfOptions) {
  const { input, files, ...context } = options;
  const { db, now, requestId } = context;
  const lesson = await requireLiveLesson(db, input.id);
  if (lesson.version !== input.expectedVersion) throw versionConflictError(lesson.version);
  if (lesson.pdfKey === null) return toLessonView(lesson);

  const carried = await treeBeforeWrite({ files, lesson, requestId });
  const r2 = r2DeleteSteps({ db, keys: [lesson.pdfKey, ...oldTreeKeys(lesson)], now });
  await saveLessonChanges({
    ...context,
    lesson,
    expectedVersion: input.expectedVersion,
    changes: { pdfKey: null },
    action: "lesson.pdf.remove",
    extraSteps: r2.steps,
  });
  context.afterCommit(r2.ids);
  await keepTree({ files, lesson, tree: carried, requestId });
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
