import { imageDimensionsFromData } from "image-dimensions";
import { FILE_ID, PICTURE_NAME, PICTURE_PIXELS_MAX, PICTURE_SIDE_MAX } from "#shared/pictures";
import type { PictureSize } from "#shared/pictures";
import { stripPictureMetadata } from "./picture-metadata.rules";

// Pure rules for uploaded files: what a file really is (from its first bytes, never its name or claimed type),
// and the R2 keys and URLs for each kind. Tested without a database.

export type PictureExtension = "png" | "jpg" | "webp";

export interface FileKind {
  extension: PictureExtension | "pdf";
  contentType: string;
}

interface ImageKind extends FileKind {
  extension: PictureExtension;
}

/** A picture's kind with its width and height, which its stored name carries (decision 0076). */
export type PictureKind = ImageKind & PictureSize;

const PNG: ImageKind = { extension: "png", contentType: "image/png" };
const JPEG: ImageKind = { extension: "jpg", contentType: "image/jpeg" };
const WEBP: ImageKind = { extension: "webp", contentType: "image/webp" };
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
export function sniffImage(bytes: Uint8Array): ImageKind | null {
  if (startsWith({ bytes, prefix: [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A] })) return PNG;
  if (startsWith({ bytes, prefix: [0xFF, 0xD8, 0xFF] })) return JPEG;
  if (startsWith({ bytes, prefix: ascii("RIFF") }) && startsWith({ bytes, prefix: ascii("WEBP"), offset: 8 })) return WEBP;
  return null;
}

const hasTooManyPixels = ({ width, height }: PictureSize) =>
  width > PICTURE_SIDE_MAX || height > PICTURE_SIDE_MAX || width * height > PICTURE_PIXELS_MAX;

/**
 * True when any frame header in a JPEG is over the limit. The package reads the first one it reaches, and a crafted file
 * can lead it past the one a browser draws (a segment length after a marker that has none). Real headers are all here:
 * marker, length (8 + 3 per colour channel), precision, height, width, channels.
 */
function hasLargeJpegFrame(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = bytes.indexOf(0xFF); at !== -1 && at + 10 <= bytes.length; at = bytes.indexOf(0xFF, at + 1)) {
    const marker = bytes[at + 1]!;
    if (marker < 0xC0 || marker > 0xCF || marker === 0xC4 || marker === 0xC8 || marker === 0xCC) continue;
    const channels = bytes[at + 9]!;
    if (channels < 1 || channels > 4 || view.getUint16(at + 2) !== 8 + 3 * channels) continue;
    if (hasTooManyPixels({ height: view.getUint16(at + 5), width: view.getUint16(at + 7) })) return true;
  }
  return false;
}

/**
 * A picture's kind, width and height from its header; nothing is decoded. Null when it isn't an allowed picture or its
 * header can't be read or the file is cut (its hidden data couldn't be removed before it is stored, decision 0077),
 * "too_many_pixels" over the limit. The size is the one before a photo is turned upright.
 */
export function readPicture(bytes: Uint8Array): PictureKind | "too_many_pixels" | null {
  // First, because the package also reads GIF, AVIF and HEIC, which are not allowed.
  const kind = sniffImage(bytes);
  const size = kind && imageDimensionsFromData(bytes);
  if (!size || size.width === 0 || size.height === 0) return null;
  if (hasTooManyPixels(size) || (kind === JPEG && hasLargeJpegFrame(bytes))) return "too_many_pixels";
  if (!stripPictureMetadata({ bytes, kind: kind.extension })) return null;
  return { ...kind, width: size.width, height: size.height };
}

/** A PDF starts with "%PDF-". */
export function sniffPdf(bytes: Uint8Array): FileKind | null {
  return startsWith({ bytes, prefix: ascii("%PDF-") }) ? PDF : null;
}

// Keys: <folder>/<owner id>/<file id>.pdf, or <file id>-<width>x<height>.<ext> for a picture (one stored before decision
// 0076 has no size). The owner id lets a read check the file belongs to that row.
const FILE_NAME_PATTERN = new RegExp(`^(?:${FILE_ID}\\.pdf|${PICTURE_NAME})$`);

export const FILE_FOLDERS = {
  cover: "covers",
  lessonPdf: "lesson-pdfs",
  lessonImage: "lesson-images",
} as const;
export type FileFolder = keyof typeof FILE_FOLDERS;

export type FileKeyOptions = { ownerId: string; fileId: string } & (
  | { folder: "lessonPdf"; kind: FileKind }
  | { folder: "cover" | "lessonImage"; kind: PictureKind }
);

export function fileKey(options: FileKeyOptions) {
  const { folder, ownerId, fileId, kind } = options;
  const size = options.folder === "lessonPdf" ? "" : `-${options.kind.width}x${options.kind.height}`;
  return `${FILE_FOLDERS[folder]}/${ownerId}/${fileId}${size}.${kind.extension}`;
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
