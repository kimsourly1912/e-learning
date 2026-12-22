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

interface StartsWithOptions {
  bytes: Uint8Array;
  prefix: readonly number[];
  offset?: number;
}

function startsWith(options: StartsWithOptions) {
  const { bytes, prefix, offset = 0 } = options;
  return prefix.every((byte, index) => bytes[offset + index] === byte);
}

const ascii = (text: string) => [...text].map((char) => char.charCodeAt(0));

/** PNG, JPEG or WebP by signature; null for anything else (SVG is never allowed: it can carry scripts). */
export function sniffImage(bytes: Uint8Array): FileKind | null {
  if (startsWith({ bytes, prefix: [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A] })) return PNG;
  if (startsWith({ bytes, prefix: [0xFF, 0xD8, 0xFF] })) return JPEG;
  if (startsWith({ bytes, prefix: ascii("RIFF") }) && startsWith({ bytes, prefix: ascii("WEBP"), offset: 8 })) return WEBP;
  return null;
}

/** A PDF starts with "%PDF-". */
export function sniffPdf(bytes: Uint8Array): FileKind | null {
  return startsWith({ bytes, prefix: ascii("%PDF-") }) ? PDF : null;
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
  /** Course id -> its cover keys: the live course's and (M23) its open update's. */
  covers: Map<string, string[]>;
  /** Lesson id -> the PDF keys and the image keys its saved rows show: the live lesson's and its open update's. */
  lessons: Map<string, { pdfKeys: string[]; imageKeys: string[] }>;
}

interface IsFileKeySavedOptions {
  key: string;
  parsed: ParsedFileKey;
  owners: FileOwnerRows;
}

/**
 * True when a saved row points at the key: a cover of the course, a PDF of the lesson or an image in its saved text,
 * live or in an open update (M23: an update's files are kept until it is published or discarded).
 */
export function isFileKeySaved(options: IsFileKeySavedOptions) {
  const { key, parsed, owners } = options;
  if (parsed.folder === "cover") return owners.covers.get(parsed.ownerId)?.includes(key) ?? false;
  const lesson = owners.lessons.get(parsed.ownerId);
  if (!lesson) return false;
  return parsed.folder === "lessonPdf" ? lesson.pdfKeys.includes(key) : lesson.imageKeys.includes(key);
}
