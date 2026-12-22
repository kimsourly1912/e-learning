import { DOCUMENT_MAX_LENGTH } from "#shared/documents";
import type { DocumentTree, DocumentTreeNode } from "#shared/documents";
import { PICTURE_NAME } from "#shared/pictures";
import { FILE_FOLDERS } from "./files.rules";

// Document lessons are Markdown (decision 0046). This file holds the light rules every lesson read and delete needs:
// limits, the image keys a stored body shows and where its render tree lives in R2. It loads no parser or
// highlighter; those are in markdown.rules.ts and document-tree.rules.ts, loaded only on a save, a preview or a
// missing tree. Pure and tested without a database.

/** Limits that keep one save cheap to check and one page cheap to render. */
export const DOCUMENT_LIMITS = { maxLength: DOCUMENT_MAX_LENGTH, maxDepth: 24, maxNodes: 20_000 } as const;

/**
 * Raised when the render tree's shape changes. Stored trees of another format are never read; they are rebuilt.
 * 2 (M16): headings get `section-<slug>` ids and `#slug` links point at them.
 */
export const DOCUMENT_TREE_FORMAT = 2;

/** R2 folder of the highlighted render trees. Never served by /files: the tree goes out through the player read. */
export const DOCUMENT_TREE_FOLDER = "lesson-documents";

const IMAGE_FILE_PATTERN = new RegExp(`^${PICTURE_NAME}$`);

/**
 * Where the render trees of private course updates are stored (M23): under the update's id, so the daily job deletes a
 * gone update's trees by prefix. Never read by learners.
 */
export const UPDATE_TREE_FOLDER = `${DOCUMENT_TREE_FOLDER}/updates`;

/** Where a lesson's render tree for one version is stored: a live lesson's, or (M23) a lesson of an open update. */
export function documentTreeKey(options: { lessonId: string; version: number; updateId?: string }) {
  const { lessonId, version, updateId } = options;
  const folder = updateId === undefined ? DOCUMENT_TREE_FOLDER : `${UPDATE_TREE_FOLDER}/${updateId}`;
  return `${folder}/${lessonId}/${version}.f${DOCUMENT_TREE_FORMAT}.json`;
}

interface IsOwnLessonImageOptions {
  src: unknown;
  lessonId: string;
}

/** An image may only show a file uploaded for this lesson: /files/lesson-images/<lessonId>/<a stored picture's name>. */
export function isOwnLessonImage(options: IsOwnLessonImageOptions) {
  const { src, lessonId } = options;
  if (typeof src !== "string") return false;
  const prefix = `/files/${FILE_FOLDERS.lessonImage}/${lessonId}/`;
  return src.startsWith(prefix) && IMAGE_FILE_PATTERN.test(src.slice(prefix.length));
}

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * The R2 keys of this lesson's images in a stored body (for deleting them with the lesson, and for serving them to
 * learners). Read with a strict pattern: only `/files/lesson-images/<this lesson>/<a stored picture's name>` counts,
 * with a size in the name or without. A saved body passed the allowlist, so every image in it has this form; the same
 * text inside a code block also counts, which only keeps that file of this lesson (harmless).
 */
export function markdownImageKeys(options: { lessonId: string; markdown: string | null }) {
  const { lessonId, markdown } = options;
  if (!markdown) return [];
  const pattern = new RegExp(`/files/(${FILE_FOLDERS.lessonImage}/${escapeRegExp(lessonId)}/${PICTURE_NAME})(?![\\w.-])`, "g");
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
  const keys = lessonUploadKeys(row);
  if (row.documentBody !== null) keys.push(documentTreeKey({ lessonId: row.id, version: row.version }));
  return keys;
}

/** The files an author uploaded that a lesson row points at: its images and PDF, without the render tree. */
export function lessonUploadKeys(row: Omit<LessonFileRow, "version">) {
  const keys = [...markdownImageKeys({ lessonId: row.id, markdown: row.documentBody })];
  if (row.pdfKey) keys.push(row.pdfKey);
  return keys;
}

/** Longest search snippet taken from a lesson's text (docs/markdown-lessons.md "SEO"). */
export const DOCUMENT_SNIPPET_MAX = 155;

/** Elements whose text isn't prose: code, diagrams and embeds never become the snippet. */
const NOT_PROSE = new Set(["pre", "code-group", "video-embed"]);

interface CollectTextOptions {
  nodes: readonly DocumentTreeNode[];
  inParagraph: boolean;
  out: { paragraphs: string[]; other: string[] };
}

function collectText(options: CollectTextOptions) {
  const { nodes, inParagraph, out } = options;
  for (const node of nodes) {
    if (typeof node === "string") {
      (inParagraph ? out.paragraphs : out.other).push(node);
      continue;
    }
    const [tag, , ...children] = node;
    if (NOT_PROSE.has(tag)) continue;
    collectText({ nodes: children, inParagraph: inParagraph || tag === "p", out });
    // Block boundaries become spaces, so words of two paragraphs never run together.
    (inParagraph ? out.paragraphs : out.other).push(" ");
  }
}

interface DocumentSnippetOptions {
  tree: DocumentTree;
  max?: number;
}

/**
 * The search snippet of a lesson without a description: the text of its paragraphs (else of any prose), spaces
 * collapsed, cut at a word to at most `max` characters with "…" when longer. Pure; reads the render tree only.
 */
export function documentSnippet(options: DocumentSnippetOptions) {
  const { tree, max = DOCUMENT_SNIPPET_MAX } = options;
  const out = { paragraphs: [] as string[], other: [] as string[] };
  collectText({ nodes: tree.nodes, inParagraph: false, out });
  const clean = (parts: string[]) => parts.join("").replace(/\s+/g, " ").trim();
  const text = clean(out.paragraphs) || clean(out.other);
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const atWord = cut.lastIndexOf(" ");
  return `${(atWord > max / 2 ? cut.slice(0, atWord) : cut).trimEnd()}…`;
}
