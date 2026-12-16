import { DOCUMENT_MAX_LENGTH } from "#shared/documents";
import { FILE_FOLDERS } from "./files.rules";

// Document lessons are Markdown (decision 0046). This file holds the light rules every lesson read and delete needs:
// limits, the image keys a stored body shows and where its render tree lives in R2. It loads no parser or
// highlighter; those are in markdown.rules.ts and document-tree.rules.ts, loaded only on a save, a preview or a
// missing tree. Pure and tested without a database.

/** Limits that keep one save cheap to check and one page cheap to render. */
export const DOCUMENT_LIMITS = { maxLength: DOCUMENT_MAX_LENGTH, maxDepth: 24, maxNodes: 20_000 } as const;

/** Raised when the render tree's shape changes. Stored trees of another format are never read; they are rebuilt. */
export const DOCUMENT_TREE_FORMAT = 1;

/** R2 folder of the highlighted render trees. Never served by /files: the tree goes out through the player read. */
export const DOCUMENT_TREE_FOLDER = "lesson-documents";

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const IMAGE_FILE_PATTERN = new RegExp(`^${UUID}\\.(png|jpg|webp)$`);

/** Where a lesson's render tree for one version is stored. */
export function documentTreeKey(options: { lessonId: string; version: number }) {
  const { lessonId, version } = options;
  return `${DOCUMENT_TREE_FOLDER}/${lessonId}/${version}.f${DOCUMENT_TREE_FORMAT}.json`;
}

/** An image may only show a file uploaded for this lesson: /files/lesson-images/<lessonId>/<uuid>.<ext>. */
export function isOwnLessonImage(src: unknown, lessonId: string) {
  if (typeof src !== "string") return false;
  const prefix = `/files/${FILE_FOLDERS.lessonImage}/${lessonId}/`;
  return src.startsWith(prefix) && IMAGE_FILE_PATTERN.test(src.slice(prefix.length));
}

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * The R2 keys of this lesson's images in a stored body (for deleting them with the lesson, and for serving them to
 * learners). Read with a strict pattern: only `/files/lesson-images/<this lesson>/<uuid>.<ext>` counts. A saved body
 * passed the allowlist, so every image in it has this form; the same text inside a code block also counts, which only
 * keeps that file of this lesson (harmless).
 */
export function markdownImageKeys(options: { lessonId: string; markdown: string | null }) {
  const { lessonId, markdown } = options;
  if (!markdown) return [];
  const pattern = new RegExp(`/files/(${FILE_FOLDERS.lessonImage}/${escapeRegExp(lessonId)}/${UUID}\\.(?:png|jpg|webp))(?![\\w.-])`, "g");
  return [...new Set([...markdown.matchAll(pattern)].map((match) => match[1]!))];
}

export interface LessonFileRow {
  id: string;
  version: number;
  pdfKey: string | null;
  documentBody: string | null;
}

/**
 * Every R2 key a lesson row owns as it is: its PDF, the images its body shows and the render tree of its current
 * version. Used when the lesson leaves (deleted or removed with its section or course).
 */
export function lessonFileKeys(row: LessonFileRow) {
  const keys = [...markdownImageKeys({ lessonId: row.id, markdown: row.documentBody })];
  if (row.pdfKey) keys.push(row.pdfKey);
  if (row.documentBody !== null) keys.push(documentTreeKey({ lessonId: row.id, version: row.version }));
  return keys;
}

/** Only absolute http(s) and mailto links, and paths on this site under /courses/. Everything else is refused. */
export function isAllowedLinkHref(value: unknown) {
  if (typeof value !== "string" || value.length === 0 || value.length > 2000 || value.trim() !== value) return false;
  if (value.startsWith("/")) {
    return value.startsWith("/courses/") && !value.includes("..") && !value.includes("\\") && !value.includes("//");
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return url.protocol === "https:" || url.protocol === "http:" || url.protocol === "mailto:";
}
