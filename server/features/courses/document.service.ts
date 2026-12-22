import type { DocumentProblem, DocumentTree } from "#shared/documents";
import type { FileStore } from "#server/utils/file-store";
import { logError } from "#server/utils/log";
import { documentInvalidError } from "./courses.errors";
import { DOCUMENT_TREE_FORMAT, documentTreeKey } from "./document.rules";

// Document lessons' Markdown and render trees (decision 0046). A save and a preview parse, check and highlight; the
// highlighted tree is kept in R2 keyed by lesson id, version and format, so a page render only reads JSON. The parser
// and Shiki are imported here on first use only, so a Worker isolate that only renders pages never loads them
// (their first use costs hundreds of ms CPU, docs/spikes/markdown-documents.md).

export interface PreparedDocument {
  /** The canonical Markdown to store. */
  markdown: string;
  tree: DocumentTree;
  problems: DocumentProblem[];
}

/** Checks the Markdown and builds its render tree (refused parts left out of the tree). */
export async function prepareDocument(options: { markdown: string; lessonId: string }): Promise<PreparedDocument> {
  const [{ checkMarkdown }, { buildDocumentTree }] = await Promise.all([import("./markdown.rules"), import("./document-tree.rules")]);
  const checked = await checkMarkdown(options);
  return { markdown: checked.markdown, tree: buildDocumentTree(checked.nodes), problems: checked.problems };
}

/**
 * The allowlist's problems for a lesson file's body when there is no lesson (the public format check, M18). Same
 * rules as a save, images checked by shape only. Builds no render tree (nothing is shown). Throws 400
 * DOCUMENT_TOO_LARGE past the limits.
 */
export async function checkFormatDocument(options: { markdown: string }): Promise<DocumentProblem[]> {
  const { checkFormatMarkdown } = await import("./markdown.rules");
  return (await checkFormatMarkdown(options)).problems;
}

/** For a save: the checked document, or 400 DOCUMENT_INVALID with every problem (`data.problems`). */
export async function requireValidDocument(options: { markdown: string; lessonId: string }) {
  const prepared = await prepareDocument(options);
  if (prepared.problems.length > 0) throw documentInvalidError(prepared.problems);
  return prepared;
}

export interface StoreDocumentTreeOptions {
  files: FileStore;
  lessonId: string;
  version: number;
  /** The open update the lesson belongs to (M23): its tree goes under the update's id. */
  updateId?: string;
  tree: DocumentTree;
  requestId?: string;
}

/**
 * Stores a render tree after its save committed. Best effort: a failed put only costs a rebuild on the next read, so
 * it is logged, never thrown. Written after the commit, so a save that lost a version race never writes a tree.
 */
export async function storeDocumentTree(options: StoreDocumentTreeOptions) {
  const { files, lessonId, version, updateId, tree, requestId } = options;
  const key = documentTreeKey({ lessonId, version, updateId });
  try {
    await files.put(key, new TextEncoder().encode(JSON.stringify(tree)), "application/json");
  } catch (error) {
    logError({ message: "document tree put failed", error, fields: { requestId, key } });
  }
}

function isTree(value: unknown): value is DocumentTree {
  return typeof value === "object" && value !== null && (value as DocumentTree).format === DOCUMENT_TREE_FORMAT
    && Array.isArray((value as DocumentTree).nodes);
}

export interface LoadDocumentTreeOptions {
  files: FileStore;
  lessonId: string;
  version: number;
  /** The open update the lesson belongs to (M23). */
  updateId?: string;
  /** The stored Markdown of that version, to rebuild from when the tree is missing. */
  markdown: string;
  /** Store a rebuilt tree (default). False for a caller that is about to bump the version and store its own. */
  persist?: boolean;
  requestId?: string;
}

/**
 * The render tree of a lesson version: read from R2, or rebuilt from its Markdown (and stored) when missing or of
 * another format. A rebuilt tree comes from the same allowlist; if a stricter allowlist now finds problems in old
 * Markdown, the refused parts are left out, never shown.
 */
export async function loadDocumentTree(options: LoadDocumentTreeOptions): Promise<DocumentTree> {
  const { files, lessonId, version, updateId, markdown, persist = true, requestId } = options;
  const key = documentTreeKey({ lessonId, version, updateId });
  try {
    const blob = await files.get(key);
    if (blob) {
      const stored: unknown = JSON.parse(await blob.text());
      if (isTree(stored)) return stored;
    }
  } catch (error) {
    logError({ message: "document tree read failed", error, fields: { requestId, key } });
  }
  const { tree } = await prepareDocument({ markdown, lessonId });
  if (persist) await storeDocumentTree({ files, lessonId, version, updateId, tree, requestId });
  return tree;
}
