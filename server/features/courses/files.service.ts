import { outboxMessageStatement } from "#server/features/outbox";
import type { BatchStep } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import { sweepFiles } from "#server/utils/file-store";
import type { FileStore, StoredFileInfo } from "#server/utils/file-store";
import { logError } from "#server/utils/log";
import { LIVE_CONTENT, UPDATE_CONTENT } from "./content-target";
import { findCourseUpdate, listCourseUpdateIds, listUpdateCoversByCourseIds } from "./course-updates.repository";
import { findCourseOfFile, listCourseCoversByIds } from "./courses.repository";
import { fileTypeNotAllowedError, imageMissingError, imageTooManyPixelsError } from "./courses.errors";
import { markdownImageKeys, UPDATE_TREE_FOLDER } from "./document.rules";
import { FILE_FOLDERS, fileUrl, isFileKeySaved, parseFileKey, parseFileName, UNSAVED_UPLOAD_KEEP_MS } from "./files.rules";
import type { FileKind, FileOwnerRows } from "./files.rules";
import { findLesson, listLessonFilesByIds } from "./lessons.repository";
import type { LearnerCourseStatus } from "./player.repository";
import { stripPictureMetadata } from "./picture-metadata.rules";
import { playerLessonShowsImage } from "./player.service";

// Uploaded files: storing one with its database change, deleting old ones through the outbox, and deciding
// which stored file a URL may read.

export interface R2DeleteStepsOptions {
  db: Db;
  keys: (string | null | undefined)[];
  now: number;
}

/** Outbox messages that delete these R2 keys once the batch commits. Put the steps in the same batch. */
export function r2DeleteSteps(options: R2DeleteStepsOptions) {
  const { db, keys, now } = options;
  const unique = [...new Set(keys.filter((key): key is string => typeof key === "string" && key.length > 0))];
  const messages = unique.map((key) => outboxMessageStatement({ db, message: { kind: "r2_delete", payload: { key } }, now }));
  const steps: BatchStep[] = messages.map((message) => ({ statement: message.statement }));
  return { steps, ids: messages.map((message) => message.id) };
}

export interface ReadUploadOptions<Kind extends FileKind> {
  file: File;
  /** `readPicture` or `sniffPdf`. */
  read: (bytes: Uint8Array) => Kind | "too_many_pixels" | null;
}

/**
 * The upload's bytes and real kind. Refuses a file whose first bytes don't match or whose picture header can't be read,
 * or a cut picture (400 FILE_TYPE_NOT_ALLOWED), and a picture over the pixel limit (400 IMAGE_TOO_MANY_PIXELS).
 */
export async function readUpload<Kind extends FileKind>(options: ReadUploadOptions<Kind>) {
  const { file, read } = options;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = read(bytes);
  if (kind === null) throw fileTypeNotAllowedError();
  if (kind === "too_many_pixels") throw imageTooManyPixelsError();
  return { bytes, kind };
}

/**
 * The bytes to store for a file: a picture without its hidden data (decision 0077), a PDF as it is. Every path calls
 * this right before `files.put`, so none can store a picture as it came.
 */
export function bytesToStore(options: { bytes: Uint8Array; kind: FileKind }) {
  const { bytes, kind } = options;
  if (kind.extension === "pdf") return bytes;
  const stripped = stripPictureMetadata({ bytes, kind: kind.extension });
  if (!stripped) throw fileTypeNotAllowedError();
  return stripped;
}

export interface WithStoredFileOptions<T> {
  files: FileStore;
  key: string;
  bytes: Uint8Array;
  kind: FileKind;
  requestId: string;
  /** The database change that points at the new file. */
  write: () => Promise<T>;
}

/**
 * Puts the file in R2 (a picture without its hidden data), then runs the database change. If the change fails, the new file is deleted again, so a
 * refused save leaves nothing behind. (If that delete also fails, the file stays unused in R2; it is logged.)
 */
export async function withStoredFile<T>(options: WithStoredFileOptions<T>) {
  const { files, key, bytes, kind, requestId, write } = options;
  await files.put(key, bytesToStore({ bytes, kind }), kind.contentType);
  try {
    return await write();
  } catch (error) {
    await files.delete(key).catch((deleteError: unknown) => {
      logError({
        message: "could not delete an upload after its save failed",
        error: deleteError,
        fields: { requestId, key },
      });
    });
    throw error;
  }
}

export interface StoredFileRequest {
  db: Db;
  /** The URL's folder: covers, lesson-pdfs or lesson-images. */
  folder: string;
  /** The course or lesson id in the URL. */
  ownerId: string;
  /** The file name in the URL (<uuid>-<width>x<height>.<ext>, or <uuid>.<ext>). */
  fileName: string;
}

export interface StoredFile {
  key: string;
  kind: FileKind;
  /**
   * Anyone may read it: the cover of a published course (plan M6), and an image that a visible document lesson of a
   * published course shows in its saved text (M16: document lessons are public pages).
   */
  isPublic: boolean;
  /**
   * Signed-in learners who may open this course may read it too (plan M8): an image that a visible document
   * lesson shows in its saved text. Null for files only the author reads (a PDF is downloaded through
   * document.download, never this URL; an image the saved text doesn't show stays the author's).
   */
  learnerCourse: { id: string; status: LearnerCourseStatus } | null;
  /** The author whose course the file belongs to: the only author who may read a file that isn't public (M27). */
  courseOwnerId: string;
}

/** A file only the course's owner reads: one of an open update (M23), or an image the saved text doesn't show. */
async function ownerOnlyFile(options: { db: Db; courseId: string; key: string; kind: FileKind }): Promise<StoredFile | null> {
  const { db, courseId, key, kind } = options;
  const course = await findCourseOfFile({ db, id: courseId });
  return course ? { key, kind, isPublic: false, learnerCourse: null, courseOwnerId: course.ownerId } : null;
}

/**
 * The stored file a URL names, or null if there is none. Only the file a row really points at is served (an old
 * cover or PDF that was replaced is not), and images only under their own lesson. Who may read is checked by the
 * caller: anyone for a public file (a published course's cover, a public document's image), learners of the course
 * for `learnerCourse` (an unpublished course they started), and the course's owner for everything (fileAccess). A PDF is never public. A
 * file that only a course's open update points at (M23) is the owner's alone until the update is published.
 */
export async function findStoredFile(options: StoredFileRequest): Promise<StoredFile | null> {
  const { db, folder, ownerId, fileName } = options;
  const parsed = parseFileName(fileName);
  if (!parsed) return null;
  const key = `${folder}/${ownerId}/${parsed.name}`;

  if (folder === FILE_FOLDERS.cover) {
    const course = await findCourseOfFile({ db, id: ownerId });
    if (!course) return null;
    const file = { key, kind: parsed.kind, learnerCourse: null, courseOwnerId: course.ownerId };
    if (course.coverKey === key) return { ...file, isPublic: course.status === "published" };
    const update = await findCourseUpdate({ db, courseId: course.id });
    return update?.coverKey === key ? { ...file, isPublic: false } : null;
  }
  if (folder === FILE_FOLDERS.lessonPdf) {
    const lesson = await findLesson({ db, target: LIVE_CONTENT, id: ownerId });
    if (lesson?.pdfKey === key) return ownerOnlyFile({ db, courseId: lesson.courseId, key, kind: parsed.kind });
    const updateLesson = await findLesson({ db, target: UPDATE_CONTENT, id: ownerId });
    return updateLesson?.pdfKey === key ? ownerOnlyFile({ db, courseId: updateLesson.courseId, key, kind: parsed.kind }) : null;
  }
  if (folder === FILE_FOLDERS.lessonImage) {
    if (parsed.kind.extension === "pdf") return null;
    const lesson = await findLesson({ db, target: LIVE_CONTENT, id: ownerId });
    if (lesson?.type !== "document") {
      // A document lesson added inside an open update has no live row yet: its images are the author's.
      const updateLesson = await findLesson({ db, target: UPDATE_CONTENT, id: ownerId });
      return updateLesson?.type === "document" ? ownerOnlyFile({ db, courseId: updateLesson.courseId, key, kind: parsed.kind }) : null;
    }
    const shown = await playerLessonShowsImage({ db, courseId: lesson.courseId, lessonId: lesson.id, key });
    if (!shown) return ownerOnlyFile({ db, courseId: lesson.courseId, key, kind: parsed.kind });
    const course = await findCourseOfFile({ db, id: lesson.courseId });
    if (!course) return null;
    return {
      key,
      kind: parsed.kind,
      isPublic: course.status === "published",
      learnerCourse: { id: course.id, status: course.status },
      courseOwnerId: course.ownerId,
    };
  }
  return null;
}

export interface DeleteUnsavedUploadsOptions {
  db: Db;
  files: FileStore;
  now: number;
}

/**
 * The daily job's upload sweep (plan M13, deferred from M4): deletes covers, lesson PDFs and lesson images that no
 * saved course or lesson points at, once they are 7 days old. A lesson image is stored before the author saves the
 * document, so a younger one may still be in an open editor; covers and PDFs are saved with their row, so theirs are
 * left over from a failed save or a lost outbox delete. Removed lessons still own their files, and so do the rows of an
 * open update (M23). Rows are read per page of files, just before the deletes. Then it deletes the render trees of
 * updates that are gone (published or discarded), whatever their age: nothing reads them. Returns how many it deleted.
 */
export async function deleteUnsavedUploads(options: DeleteUnsavedUploadsOptions) {
  const { db, files, now } = options;
  const uploadedBefore = now - UNSAVED_UPLOAD_KEEP_MS;

  async function pick(page: StoredFileInfo[]) {
    const candidates = page.flatMap((file) => {
      const parsed = file.uploadedAt <= uploadedBefore ? parseFileKey(file.key) : null;
      return parsed ? [{ key: file.key, parsed }] : [];
    });
    const courseIds = [...new Set(candidates.filter((file) => file.parsed.folder === "cover").map((file) => file.parsed.ownerId))];
    const lessonIds = [...new Set(candidates.filter((file) => file.parsed.folder !== "cover").map((file) => file.parsed.ownerId))];
    const [covers, updateCovers, lessonFiles, updateLessonFiles] = await Promise.all([
      listCourseCoversByIds({ db, ids: courseIds }),
      listUpdateCoversByCourseIds({ db, ids: courseIds }),
      listLessonFilesByIds({ db, target: LIVE_CONTENT, ids: lessonIds }),
      listLessonFilesByIds({ db, target: UPDATE_CONTENT, ids: lessonIds }),
    ]);
    const owners: FileOwnerRows = { covers: new Map(), lessons: new Map() };
    for (const row of [...covers, ...updateCovers]) {
      if (row.coverKey) owners.covers.set(row.id, [...(owners.covers.get(row.id) ?? []), row.coverKey]);
    }
    for (const row of [...lessonFiles, ...updateLessonFiles]) {
      const owned = owners.lessons.get(row.id) ?? { pdfKeys: [], imageKeys: [] };
      if (row.pdfKey) owned.pdfKeys.push(row.pdfKey);
      owned.imageKeys.push(...markdownImageKeys({ lessonId: row.id, markdown: row.documentBody }));
      owners.lessons.set(row.id, owned);
    }
    return candidates.filter((file) => !isFileKeySaved({ key: file.key, parsed: file.parsed, owners })).map((file) => file.key);
  }

  async function pickGoneUpdateTrees(page: StoredFileInfo[]) {
    const open = new Set(await listCourseUpdateIds(db));
    return page
      .filter((file) => {
        const updateId = file.key.slice(UPDATE_TREE_FOLDER.length + 1).split("/")[0];
        return updateId !== undefined && updateId !== "" && !open.has(updateId);
      })
      .map((file) => file.key);
  }

  let deleted = 0;
  for (const folder of Object.values(FILE_FOLDERS)) {
    deleted += await sweepFiles({ files, prefix: `${folder}/`, pick });
  }
  deleted += await sweepFiles({ files, prefix: `${UPDATE_TREE_FOLDER}/`, pick: pickGoneUpdateTrees });
  return deleted;
}

export interface RequireStoredImagesOptions {
  files: FileStore;
  /** R2 keys of the images a save adds (ones the saved document didn't already show). */
  keys: string[];
}

/**
 * Refuses a document save that adds an image no longer stored (409 IMAGE_MISSING), instead of saving a broken image.
 * The daily job removes uploads nothing saved points at after 7 days, so an editor left open that long can hold one.
 * This also narrows decision 0036's race to the moment between this check and the save's commit.
 */
export async function requireStoredImages(options: RequireStoredImagesOptions) {
  const { files, keys } = options;
  const unique = [...new Set(keys)];
  const stored = await Promise.all(unique.map((key) => files.exists(key)));
  const missing = unique.filter((_, index) => !stored[index]);
  if (missing.length > 0) throw imageMissingError(missing.map((key) => fileUrl(key)));
}
