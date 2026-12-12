// Pure rules for uploaded files: what a file really is (from its first bytes, never its name or claimed type),
// and the R2 keys and URLs for each kind. Tested without a database.

export interface FileKind {
  extension: "png" | "jpg" | "webp" | "pdf";
  contentType: string;
}

const PNG: FileKind = { extension: "png", contentType: "image/png" };
const JPEG: FileKind = { extension: "jpg", contentType: "image/jpeg" };
const WEBP: FileKind = { extension: "webp", contentType: "image/webp" };
const PDF: FileKind = { extension: "pdf", contentType: "application/pdf" };

const KINDS_BY_EXTENSION: Record<string, FileKind> = { png: PNG, jpg: JPEG, webp: WEBP, pdf: PDF };

function startsWith(bytes: Uint8Array, prefix: readonly number[], offset = 0) {
  return prefix.every((byte, index) => bytes[offset + index] === byte);
}

const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));

/** PNG, JPEG or WebP by signature; null for anything else (SVG is never allowed: it can carry scripts). */
export function sniffImage(bytes: Uint8Array): FileKind | null {
  if (startsWith(bytes, [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])) return PNG;
  if (startsWith(bytes, [0xFF, 0xD8, 0xFF])) return JPEG;
  if (startsWith(bytes, ascii("RIFF")) && startsWith(bytes, ascii("WEBP"), 8)) return WEBP;
  return null;
}

/** A PDF starts with "%PDF-". */
export function sniffPdf(bytes: Uint8Array): FileKind | null {
  return startsWith(bytes, ascii("%PDF-")) ? PDF : null;
}

// Keys: <folder>/<owner id>/<file id>.<ext>. The owner id lets a read check the file belongs to that row.
const FILE_NAME_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp|pdf)$/;

export const FILE_FOLDERS = {
  cover: "covers",
  lessonPdf: "lesson-pdfs",
  lessonImage: "lesson-images",
} as const;
export type FileFolder = keyof typeof FILE_FOLDERS;

export interface FileKeyOptions {
  folder: FileFolder;
  ownerId: string;
  fileId: string;
  kind: FileKind;
}

export function fileKey(options: FileKeyOptions) {
  const { folder, ownerId, fileId, kind } = options;
  return `${FILE_FOLDERS[folder]}/${ownerId}/${fileId}.${kind.extension}`;
}

/** The URL the Worker serves a stored file at: /files/<folder>/<owner id>/<file name>. */
export function fileUrl(key: string) {
  return `/files/${key}`;
}

export interface ParsedFileName {
  name: string;
  kind: FileKind;
}

/** Checks a file name from a URL (no paths, no other extensions) and gives its kind. */
export function parseFileName(name: string): ParsedFileName | null {
  if (!FILE_NAME_PATTERN.test(name)) return null;
  const extension = name.slice(name.lastIndexOf(".") + 1);
  const kind = KINDS_BY_EXTENSION[extension];
  return kind ? { name, kind } : null;
}

/** An upload no saved course or lesson points at is deleted this long after its upload (owner's decision, M13). */
export const UNSAVED_UPLOAD_KEEP_MS = 7 * 24 * 60 * 60 * 1000;

export interface ParsedFileKey {
  folder: FileFolder;
  ownerId: string;
}

const KEY_PATTERN = /^([a-z-]+)\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/([^/]+)$/;

/** The folder and owner id of a key this feature writes, or null for any other key. */
export function parseFileKey(key: string): ParsedFileKey | null {
  const match = KEY_PATTERN.exec(key);
  if (!match) return null;
  const [, folderName, ownerId, name] = match;
  const folder = (Object.keys(FILE_FOLDERS) as FileFolder[]).find((candidate) => FILE_FOLDERS[candidate] === folderName);
  if (!folder || !ownerId || !name || !parseFileName(name)) return null;
  return { folder, ownerId };
}

export interface FileOwnerRows {
  /** Course id -> its cover key. */
  covers: Map<string, string | null>;
  /** Lesson id -> its PDF key and the image keys its saved text shows. */
  lessons: Map<string, { pdfKey: string | null; imageKeys: string[] }>;
}

/** True when a saved row points at the key: the course's cover, the lesson's PDF or an image in its saved text. */
export function isFileKeySaved(key: string, parsed: ParsedFileKey, owners: FileOwnerRows) {
  if (parsed.folder === "cover") return owners.covers.get(parsed.ownerId) === key;
  const lesson = owners.lessons.get(parsed.ownerId);
  if (!lesson) return false;
  return parsed.folder === "lessonPdf" ? lesson.pdfKey === key : lesson.imageKeys.includes(key);
}
