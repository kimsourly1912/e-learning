import { outboxMessageStatement } from "#server/features/outbox";
import type { BatchStep } from "#server/utils/batch";
import type { Db } from "#server/utils/db";
import type { FileStore } from "#server/utils/file-store";
import { logError } from "#server/utils/log";
import { findCourse } from "./courses.repository";
import { fileTypeNotAllowedError } from "./courses.errors";
import { FILE_FOLDERS, parseFileName } from "./files.rules";
import type { FileKind } from "./files.rules";
import { findLesson } from "./lessons.repository";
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

export interface ReadUploadOptions {
  file: File;
  sniff: (bytes: Uint8Array) => FileKind | null;
}

/** The upload's bytes and real kind. Refuses a file whose first bytes don't match (400 FILE_TYPE_NOT_ALLOWED). */
export async function readUpload(options: ReadUploadOptions) {
  const { file, sniff } = options;
  const bytes = new Uint8Array(await file.arrayBuffer());
  const kind = sniff(bytes);
  if (!kind) throw fileTypeNotAllowedError();
  return { bytes, kind };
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
 * Puts the file in R2, then runs the database change. If the change fails, the new file is deleted again, so a
 * refused save leaves nothing behind. (If that delete also fails, the file stays unused in R2; it is logged.)
 */
export async function withStoredFile<T>(options: WithStoredFileOptions<T>) {
  const { files, key, bytes, kind, requestId, write } = options;
  await files.put(key, bytes, kind.contentType);
  try {
    return await write();
  } catch (error) {
    await files.delete(key).catch((deleteError: unknown) => {
      logError("could not delete an upload after its save failed", deleteError, { requestId, key });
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
  /** The file name in the URL (<uuid>.<ext>). */
  fileName: string;
}

export interface StoredFile {
  key: string;
  kind: FileKind;
  /** Anyone may read it: the cover of a published course (plan M6). */
  isPublic: boolean;
  /**
   * Signed-in learners who may open this course may read it too (plan M8): an image that a visible document
   * lesson shows in its saved text. Null for files only the author reads (a PDF is downloaded through
   * document.download, never this URL; an image the saved text doesn't show stays the author's).
   */
  learnerCourse: { id: string; status: "draft" | "published" | "unpublished" } | null;
}

/**
 * The stored file a URL names, or null if there is none. Only the file a row really points at is served (an old
 * cover or PDF that was replaced is not), and images only under their own lesson. Who may read is checked by the
 * caller: anyone for a public file (a published course's cover), learners of the course for `learnerCourse`, and
 * the author for everything.
 */
export async function findStoredFile(options: StoredFileRequest): Promise<StoredFile | null> {
  const { db, folder, ownerId, fileName } = options;
  const parsed = parseFileName(fileName);
  if (!parsed) return null;
  const key = `${folder}/${ownerId}/${parsed.name}`;

  if (folder === FILE_FOLDERS.cover) {
    const course = await findCourse({ db, id: ownerId });
    return course?.coverKey === key ? { key, kind: parsed.kind, isPublic: course.status === "published", learnerCourse: null } : null;
  }
  if (folder === FILE_FOLDERS.lessonPdf) {
    const lesson = await findLesson({ db, id: ownerId });
    return lesson?.pdfKey === key ? { key, kind: parsed.kind, isPublic: false, learnerCourse: null } : null;
  }
  if (folder === FILE_FOLDERS.lessonImage) {
    if (parsed.kind.extension === "pdf") return null;
    const lesson = await findLesson({ db, id: ownerId });
    if (lesson?.type !== "document") return null;
    const shown = await playerLessonShowsImage({ db, courseId: lesson.courseId, lessonId: lesson.id, key });
    const course = shown ? await findCourse({ db, id: lesson.courseId }) : undefined;
    return { key, kind: parsed.kind, isPublic: false, learnerCourse: course ? { id: course.id, status: course.status } : null };
  }
  return null;
}
