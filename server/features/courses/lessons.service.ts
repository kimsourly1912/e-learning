import type {
  LessonCreateInput,
  LessonImageInput,
  LessonImageLinkInput,
  LessonMoveInput,
  LessonPdfInput,
  LessonPreviewDocumentInput,
  LessonReorderInput,
  LessonUpdateInput,
  LessonVersionInput,
} from "#shared/contracts/lesson";
import { auditEventStatement } from "#server/features/audit";
import type { AuditMetadata } from "#server/features/audit";
import { isBatchGuardError } from "#server/utils/batch";
import type { BatchStep } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { isForeignKeyViolation } from "#server/utils/db-errors";
import type { FileStore } from "#server/utils/file-store";
import { newId } from "#server/utils/ids";
import type { DocumentTree } from "#shared/documents";
import { logError } from "#server/utils/log";
import {
  lessonFieldsDontFitError,
  lessonNotFoundError,
  sectionNotFoundError,
  staleOrderError,
  versionConflictError,
} from "./courses.errors";
import { courseIdOf, editTargetOf, readTargetOf, runContentBatch } from "./content-target.service";
import type { CourseTarget } from "./content-target.service";
import { toLessonFile, toLessonView } from "./courses.mappers";
import { getCourseView } from "./courses.service";
import type { AuthorContext } from "./courses.types";
import { documentTreeKey, lessonFileKeys, markdownImageKeys } from "./document.rules";
import { loadDocumentTree, prepareDocument, requireValidDocument, storeDocumentTree } from "./document.service";
import type { PreparedDocument } from "./document.service";
import { fileKey, fileUrl, sniffImage, sniffPdf } from "./files.rules";
import type { FileKind } from "./files.rules";
import { r2DeleteSteps, readUpload, requireStoredImages, withStoredFile } from "./files.service";
import { readImageLink } from "./image-link.service";
import type { FetchLink } from "./image-link.service";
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

/**
 * The target of a lesson's course (where an edit goes, or for a read where it is read from) and the lesson there, or
 * 404 LESSON_NOT_FOUND (also for a removed one, and for a lesson the open update removed).
 */
async function requireLessonTarget(options: { db: Db; actorId: string; id: string; read?: boolean }): Promise<{ target: CourseTarget; lesson: LessonRow }> {
  const { db, actorId, id, read = false } = options;
  const courseId = await courseIdOf({ db, actorId, kind: "lesson", id });
  if (!courseId) throw lessonNotFoundError();
  const target = read ? await readTargetOf({ db, actorId, courseId }) : await editTargetOf({ db, actorId, courseId });
  const lesson = await findLesson({ db, target: target.content, id });
  if (!lesson || lesson.removedAt !== null) throw lessonNotFoundError();
  return { target, lesson };
}

interface RequireLiveSectionOptions {
  db: Db;
  target: CourseTarget;
  id: string;
}

async function requireLiveSection(options: RequireLiveSectionOptions) {
  const { db, target, id } = options;
  const section = await findSection({ db, target: target.content, id });
  if (!section || section.removedAt !== null || section.courseId !== target.course.id) throw sectionNotFoundError();
  return section;
}

/** Where the lesson's render trees live: under the open update's id inside an update (M23). */
function treeOwner(target: CourseTarget) {
  return target.update ? { updateId: target.update.id } : {};
}

interface OldTreeKeysOptions {
  target: CourseTarget;
  lesson: LessonRow;
}

/**
 * The old render tree of a live document lesson whose version a write bumps: deleted once the write commits (the tree
 * is keyed by version, so it would never be read again). Inside an update nothing is deleted: the daily job deletes a
 * gone update's trees by prefix.
 */
function oldTreeKeys(options: OldTreeKeysOptions) {
  const { target, lesson } = options;
  if (target.update) return [];
  return lesson.type === "document" ? [documentTreeKey({ lessonId: lesson.id, version: lesson.version })] : [];
}

/**
 * The render tree of a document lesson at its current version, read before a write that bumps the version without
 * changing the Markdown (title, PDF, move). Stored again under the new version after the commit
 * (`keepTree`), so the first learner doesn't pay the highlight (270 to 680 ms). Never fails the write: a tree that
 * can't be read or rebuilt is only rebuilt on the first read.
 */
async function treeBeforeWrite(options: { files: FileStore; target: CourseTarget; lesson: LessonRow; requestId?: string }) {
  const { files, target, lesson, requestId } = options;
  if (lesson.type !== "document") return undefined;
  try {
    return await loadDocumentTree({
      files, lessonId: lesson.id, version: lesson.version, ...treeOwner(target), markdown: lesson.documentBody ?? "", persist: false, requestId,
    });
  } catch (error) {
    logError({ message: "document tree carry-over failed", error, fields: { requestId, lessonId: lesson.id } });
    return undefined;
  }
}

async function keepTree(options: { files: FileStore; target: CourseTarget; lesson: LessonRow; tree: DocumentTree | undefined; requestId?: string }) {
  const { files, target, lesson, tree, requestId } = options;
  if (tree) await storeDocumentTree({ files, lessonId: lesson.id, version: lesson.version + 1, ...treeOwner(target), tree, requestId });
}

interface LessonConflictOrMissingOptions {
  db: Db;
  target: CourseTarget;
  id: string;
}

async function lessonConflictOrMissing(options: LessonConflictOrMissingOptions) {
  const { db, target, id } = options;
  const lesson = await findLesson({ db, target: target.content, id });
  if (!lesson || lesson.removedAt !== null) return lessonNotFoundError();
  return versionConflictError(lesson.version);
}

interface AuditLessonOptions {
  context: AuthorContext;
  action: string;
  lessonId: string;
  target: CourseTarget;
  metadata?: AuditMetadata;
}

function auditLesson(input: AuditLessonOptions) {
  const { context, ...options } = input;
  const { db, actorId, requestId, now } = context;
  const { action, lessonId, target, metadata } = options;
  const withUpdate = target.update ? { ...metadata, update: true } : metadata;
  return auditEventStatement({ db, actorId, action, targetType: "lesson", targetId: lessonId, metadata: withUpdate, requestId, now });
}

/** A lesson as the author edits it: its open update's copy while the course has one (M23). */
export async function getLesson(options: { db: Db; actorId: string; id: string }) {
  const { db, actorId, id } = options;
  return toLessonView((await requireLessonTarget({ db, actorId, id, read: true })).lesson);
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
  const { db, actorId, now } = context;
  const courseId = await courseIdOf({ db, actorId, kind: "section", id: input.sectionId });
  if (!courseId) throw sectionNotFoundError();
  const target = await editTargetOf({ db, actorId, courseId });
  const section = await requireLiveSection({ db, target, id: input.sectionId });
  const content = target.content;
  const id = newId();

  try {
    await runContentBatch({
      db,
      target,
      now,
      steps: [
        { statement: touchLiveSectionStatement({ db, target: content, id: section.id, courseId: section.courseId, now }), expectRows: 1 },
        {
          statement: insertLessonStatement({
            db,
            target: content,
            id,
            courseId: section.courseId,
            sectionId: section.id,
            type: input.type,
            title: input.title,
            durationSeconds: input.durationSeconds,
            videoSource: input.type === "video" ? input.video.source : null,
            videoRef: input.type === "video" ? input.video.ref : null,
            documentBody: input.type === "document" ? "" : null,
            now,
          }),
        },
        { statement: auditLesson({
          context,
          action: "lesson.create",
          lessonId: id,
          target,
          metadata: { sectionId: section.id, type: input.type },
        }) },
      ],
    });
  } catch (error) {
    if (isBatchGuardError(error)) throw sectionNotFoundError();
    throw error;
  }
  return getLesson({ db, actorId, id });
}

interface SaveLessonOptions extends AuthorContext {
  target: CourseTarget;
  lesson: LessonRow;
  expectedVersion: number;
  changes: LessonChanges;
  action: string;
  metadata?: AuditMetadata;
  extraSteps?: BatchStep[];
}

/** One guarded update of a live lesson plus its audit row (and any outbox steps), in one batch. */
async function saveLessonChanges(options: SaveLessonOptions) {
  const { target, lesson, expectedVersion, changes, action, metadata, extraSteps = [], ...context } = options;
  const { db, now } = context;
  try {
    await runContentBatch({
      db,
      target,
      now,
      steps: [
        { statement: updateLessonStatement({ db, target: target.content, id: lesson.id, expectedVersion, changes, now }), expectRows: 1 },
        { statement: auditLesson({ context, action, lessonId: lesson.id, target, metadata }) },
        ...extraSteps,
      ],
    });
  } catch (error) {
    if (isBatchGuardError(error)) throw await lessonConflictOrMissing({ db, target, id: lesson.id });
    throw error;
  }
}

export interface UpdateLessonOptions extends AuthorContext {
  /** Checks that images a document save adds are still stored (M13: the daily job removes unsaved ones). */
  files: FileStore;
  input: LessonUpdateInput;
}

/**
 * Saves a lesson's title, length, description and its type's own content: a video's host and id, or a
 * document's Markdown. The Markdown is checked against the allowlist (decision 0046): anything not allowed refuses the
 * save with 400 DOCUMENT_INVALID listing every problem; the stored text is the canonical form (`#` becomes `##`).
 * Fields of another type are refused. A new title rewrites the hidden slug; the address (the id) never changes
 * (decision 0054), so a published lesson can be renamed freely. Progress points at the
 * lesson id, so fixing text or swapping a video keeps every learner's progress (spec). Images the old body showed and
 * the new one doesn't, and the old version's render tree, are queued for deletion from R2 in the same batch. Images it
 * adds must still be stored (409 IMAGE_MISSING otherwise). The new tree is stored after the commit.
 */
export async function updateLesson(options: UpdateLessonOptions) {
  const { input, files, ...context } = options;
  const { db, actorId, now, afterCommit, requestId } = context;
  const { target, lesson } = await requireLessonTarget({ db, actorId, id: input.id });
  if (lesson.version !== input.expectedVersion) throw versionConflictError(lesson.version);
  if (input.video !== undefined && lesson.type !== "video") throw lessonFieldsDontFitError();
  if (input.documentBody !== undefined && lesson.type !== "document") throw lessonFieldsDontFitError();

  const changes: LessonChanges = { title: input.title, durationSeconds: input.durationSeconds };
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
    // Inside an update an image the update drops may still be the live lesson's: publish deletes what nothing uses.
    removedImages = target.update ? [] : oldKeys.filter((key) => !kept.has(key));
    const shown = new Set(oldKeys);
    await requireStoredImages({ files, keys: savedKeys.filter((key) => !shown.has(key)) });
  }

  const carried = document ? undefined : await treeBeforeWrite({ files, target, lesson, requestId });
  const r2 = r2DeleteSteps({ db, keys: [...removedImages, ...oldTreeKeys({ target, lesson })], now });
  await saveLessonChanges({
    ...context,
    target,
    lesson,
    expectedVersion: input.expectedVersion,
    changes,
    action: "lesson.update",
    extraSteps: r2.steps,
  });
  afterCommit(r2.ids);
  if (document) await storeDocumentTree({ files, lessonId: lesson.id, version: input.expectedVersion + 1, ...treeOwner(target), tree: document.tree, requestId });
  else await keepTree({ files, target, lesson, tree: carried, requestId });
  return getLesson({ db, actorId, id: lesson.id });
}

export interface PreviewLessonDocumentOptions {
  db: Db;
  actorId: string;
  input: LessonPreviewDocumentInput;
}

/**
 * The author's preview: unsaved Markdown checked and rendered exactly as a save would, with every problem listed
 * (refused parts left out of the tree). Stores nothing; images are checked against this lesson's uploads.
 */
export async function previewLessonDocument(options: PreviewLessonDocumentOptions) {
  const { db, actorId, input } = options;
  const { lesson } = await requireLessonTarget({ db, actorId, id: input.id, read: true });
  if (lesson.type !== "document") throw lessonFieldsDontFitError();
  const { tree, problems } = await prepareDocument({ markdown: input.documentBody, lessonId: lesson.id });
  return { tree, problems };
}

/**
 * A document lesson as a lesson file, for Export .md (M18). Stores nothing. A video or quiz lesson has no file:
 * 404 LESSON_NOT_FOUND, as for a missing one.
 */
export async function exportLessonDocument(options: { db: Db; actorId: string; id: string }) {
  const { db, actorId, id } = options;
  const { lesson } = await requireLessonTarget({ db, actorId, id, read: true });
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
  const { db, actorId, now, requestId } = context;
  const { target, lesson } = await requireLessonTarget({ db, actorId, id: input.id });
  if (lesson.version !== input.expectedVersion) throw versionConflictError(lesson.version);
  const destination = await requireLiveSection({ db, target, id: input.sectionId });
  if (destination.id === lesson.sectionId) return getCourseView({ db, actorId, id: lesson.courseId });
  const content = target.content;

  const carried = await treeBeforeWrite({ files, target, lesson, requestId });
  const r2 = r2DeleteSteps({ db, keys: oldTreeKeys({ target, lesson }), now });
  try {
    await runContentBatch({
      db,
      target,
      now,
      steps: [
        { statement: touchLiveSectionStatement({ db, target: content, id: destination.id, courseId: lesson.courseId, now }), expectRows: 1 },
        {
          statement: updateLessonStatement({ db, target: content, id: lesson.id, expectedVersion: input.expectedVersion, changes: { moveToSectionId: destination.id }, now }),
          expectRows: 1,
        },
        { statement: auditLesson({
          context,
          action: "lesson.move",
          lessonId: lesson.id,
          target,
          metadata: { from: lesson.sectionId, to: destination.id },
        }) },
        ...r2.steps,
      ],
    });
  } catch (error) {
    if (!isBatchGuardError(error)) throw error;
    await requireLiveSection({ db, target, id: destination.id });
    throw await lessonConflictOrMissing({ db, target, id: lesson.id });
  }
  context.afterCommit(r2.ids);
  await keepTree({ files, target, lesson, tree: carried, requestId });
  return getCourseView({ db, actorId, id: lesson.courseId });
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
  const { db, actorId, now } = context;
  const { sectionId, expectedVersion, lessonIds } = input;
  const courseId = await courseIdOf({ db, actorId, kind: "section", id: sectionId });
  if (!courseId) throw sectionNotFoundError();
  const target = await editTargetOf({ db, actorId, courseId });
  const section = await requireLiveSection({ db, target, id: sectionId });
  if (section.version !== expectedVersion) throw versionConflictError(section.version);
  const content = target.content;
  const live = await listLiveLessonIdsOfSection({ db, target: content, sectionId });
  if (!sameIds({ current: live.map((lesson) => lesson.id), proposed: lessonIds })) throw staleOrderError();

  try {
    await runContentBatch({
      db,
      target,
      now,
      steps: [
        { statement: updateSectionStatement({ db, target: content, id: sectionId, expectedVersion, now }), expectRows: 1 },
        ...lessonIds.map((id, sortOrder) => ({ statement: setLessonOrderStatement({ db, target: content, id, sectionId, sortOrder }), expectRows: 1 })),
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
  return getCourseView({ db, actorId, id: section.courseId });
}

export interface RemoveLessonOptions extends AuthorContext {
  input: LessonVersionInput;
}

/**
 * Removes a lesson. Inside an update (M23) the update's row is deleted with its questions, and nothing else happens:
 * publish soft-removes the live lesson. In a draft, while nothing refers to it, it is deleted with its quiz questions
 * and its files are queued for deletion from R2. Once learner rows point at it (from M8), the restrict key refuses the
 * delete and the lesson and its questions are soft-removed instead (removed_at): it leaves the finish rule and
 * learners keep their points (decision 0016).
 */
export async function removeLesson(options: RemoveLessonOptions) {
  const { input, ...context } = options;
  const { db, actorId, now, afterCommit } = context;
  const { id, expectedVersion } = input;
  const { target, lesson } = await requireLessonTarget({ db, actorId, id });
  if (lesson.version !== expectedVersion) throw versionConflictError(lesson.version);
  const content = target.content;

  const r2 = r2DeleteSteps({ db, keys: target.update ? [] : lessonFileKeys(lesson), now });
  try {
    await runContentBatch({
      db,
      target,
      now,
      steps: [
        { statement: deleteLessonStatement({ db, target: content, id, expectedVersion }), expectRows: 1 },
        { statement: auditLesson({ context, action: "lesson.remove", lessonId: id, target, metadata: { mode: "deleted" } }) },
        ...r2.steps,
      ],
    });
    afterCommit(r2.ids);
  } catch (error) {
    if (isBatchGuardError(error)) throw await lessonConflictOrMissing({ db, target, id });
    if (!isForeignKeyViolation(error) || target.update) throw error;
    // Removed lessons keep their files (learners' history may point at them), but not the render tree of a version
    // that will never be read again.
    const trees = r2DeleteSteps({ db, keys: oldTreeKeys({ target, lesson }), now });
    try {
      await runContentBatch({
        db,
        target,
        now,
        steps: [
          { statement: softRemoveLessonStatement({ db, id, expectedVersion, now }), expectRows: 1 },
          { statement: softRemoveQuestionsOfLessonStatement({ db, lessonId: id, now }) },
          { statement: auditLesson({
            context,
            action: "lesson.remove",
            lessonId: id,
            target,
            metadata: { mode: "removed" },
          }) },
          ...trees.steps,
        ],
      });
      afterCommit(trees.ids);
    } catch (softError) {
      if (isBatchGuardError(softError)) throw await lessonConflictOrMissing({ db, target, id });
      throw softError;
    }
  }
  return getCourseView({ db, actorId, id: lesson.courseId });
}

export interface UploadLessonPdfOptions extends AuthorContext {
  files: FileStore;
  input: LessonPdfInput;
}

/** Attaches a PDF (checked by its bytes) to a document lesson, and queues the old one for deletion. */
export async function uploadLessonPdf(options: UploadLessonPdfOptions) {
  const { files, input, ...context } = options;
  const { db, actorId, now, requestId } = context;
  const { target, lesson } = await requireLessonTarget({ db, actorId, id: input.id });
  if (lesson.type !== "document") throw lessonFieldsDontFitError();
  if (lesson.version !== input.expectedVersion) throw versionConflictError(lesson.version);

  const { bytes, kind } = await readUpload({ file: input.file, sniff: sniffPdf });
  const key = fileKey({ folder: "lessonPdf", ownerId: lesson.id, fileId: newId(), kind });
  const carried = await treeBeforeWrite({ files, target, lesson, requestId });
  // Inside an update the old PDF may still be the live lesson's: publish or discard deletes what nothing uses.
  const r2 = r2DeleteSteps({ db, keys: [target.update ? null : lesson.pdfKey, ...oldTreeKeys({ target, lesson })], now });
  await withStoredFile({
    files,
    key,
    bytes,
    kind,
    requestId,
    write: () => saveLessonChanges({
      ...context,
      target,
      lesson,
      expectedVersion: input.expectedVersion,
      changes: { pdfKey: key },
      action: "lesson.pdf.upload",
      metadata: { bytes: bytes.byteLength },
      extraSteps: r2.steps,
    }),
  });
  context.afterCommit(r2.ids);
  await keepTree({ files, target, lesson, tree: carried, requestId });
  return getLesson({ db, actorId, id: lesson.id });
}

export interface RemoveLessonPdfOptions extends AuthorContext {
  files: FileStore;
  input: LessonVersionInput;
}

export async function removeLessonPdf(options: RemoveLessonPdfOptions) {
  const { input, files, ...context } = options;
  const { db, actorId, now, requestId } = context;
  const { target, lesson } = await requireLessonTarget({ db, actorId, id: input.id });
  if (lesson.version !== input.expectedVersion) throw versionConflictError(lesson.version);
  if (lesson.pdfKey === null) return toLessonView(lesson);

  const carried = await treeBeforeWrite({ files, target, lesson, requestId });
  const r2 = r2DeleteSteps({ db, keys: [target.update ? null : lesson.pdfKey, ...oldTreeKeys({ target, lesson })], now });
  await saveLessonChanges({
    ...context,
    target,
    lesson,
    expectedVersion: input.expectedVersion,
    changes: { pdfKey: null },
    action: "lesson.pdf.remove",
    extraSteps: r2.steps,
  });
  context.afterCommit(r2.ids);
  await keepTree({ files, target, lesson, tree: carried, requestId });
  return getLesson({ db, actorId, id: lesson.id });
}

export interface UploadLessonImageOptions extends AuthorContext {
  files: FileStore;
  input: LessonImageInput;
}

async function requireDocumentLesson(options: { db: Db; actorId: string; id: string }) {
  const found = await requireLessonTarget(options);
  if (found.lesson.type !== "document") throw lessonFieldsDontFitError();
  return found;
}

interface StoreLessonImageOptions extends AuthorContext {
  files: FileStore;
  target: CourseTarget;
  lesson: LessonRow;
  bytes: Uint8Array;
  kind: FileKind;
  source: "file" | "link";
}

async function storeLessonImage(options: StoreLessonImageOptions) {
  const { files, target, lesson, bytes, kind, source, ...context } = options;
  const { db, requestId, now } = context;
  const key = fileKey({ folder: "lessonImage", ownerId: lesson.id, fileId: newId(), kind });
  const metadata = { bytes: bytes.byteLength, type: kind.extension, ...(source === "link" ? { source } : {}) };
  await withStoredFile({
    files,
    key,
    bytes,
    kind,
    requestId,
    write: () => runContentBatch({
      db,
      target,
      now,
      steps: [{ statement: auditLesson({ context, action: "lesson.image.upload", lessonId: lesson.id, target, metadata }) }],
    }),
  });
  return { src: fileUrl(key) };
}

/**
 * Stores an image for a document lesson and returns its URL for the editor. The lesson row doesn't change until
 * the author saves the document; an image left out of the saved document stays unused in R2 (current-state.md).
 */
export async function uploadLessonImage(options: UploadLessonImageOptions) {
  const { files, input, ...context } = options;
  const { target, lesson } = await requireDocumentLesson({ db: context.db, actorId: context.actorId, id: input.id });
  const { bytes, kind } = await readUpload({ file: input.file, sniff: sniffImage });
  return storeLessonImage({ ...context, files, target, lesson, bytes, kind, source: "file" });
}

export interface AddLessonImageFromLinkOptions extends AuthorContext {
  files: FileStore;
  input: LessonImageLinkInput;
  fetchLink?: FetchLink;
}

/** The same for a picture on another site: the server copies it, so the lesson never depends on that site. */
export async function addLessonImageFromLink(options: AddLessonImageFromLinkOptions) {
  const { files, input, fetchLink, ...context } = options;
  const { target, lesson } = await requireDocumentLesson({ db: context.db, actorId: context.actorId, id: input.id });
  const { bytes, kind } = await readImageLink({ url: input.url, fetchLink });
  return storeLessonImage({ ...context, files, target, lesson, bytes, kind, source: "link" });
}
