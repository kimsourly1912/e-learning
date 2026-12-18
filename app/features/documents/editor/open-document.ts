import type { JSONContent } from "@tiptap/core";
import { parseDocumentMarkdown, writeDocumentMarkdown } from "#shared/documents/markdown";
import { comarkToTiptap } from "./comark-to-tiptap";
import { documentSchema } from "./extensions";
import { keptBlockIndexes, normalizeDocument } from "./normalize-document";
import { tiptapToComark } from "./tiptap-to-comark";

// The two doors of the visual editor's conversion (M17, decision 0051).
//
// Opening: the stored Markdown is the server's canonical form. The editor opens it only when it can give it back
// unchanged: parse, convert, check against the editor's schema, convert back, write, and compare with the stored text
// byte for byte. Anything the converters don't know, or any difference, keeps the lesson in the Markdown text box with
// the reason. So the visual editor can never drop or quietly rewrite what an author wrote.
//
// Saving: the editor's document back to Markdown, checked the same way in reverse: the written Markdown is read back
// and must give the same document (after normalizeDocument takes out what Markdown can't hold and nobody would miss).
// Otherwise the save is refused with the reason, so a save can never quietly change what the author sees. The server
// then checks it like any save.

export type OpenDocumentResult = { ok: true; content: JSONContent } | { ok: false; problems: string[] };

export interface OpenDocumentOptions {
  /** The lesson's stored Markdown (document_body), as the server wrote it. */
  markdown: string;
}

/** The first line where two texts differ, for the reason shown to the author. */
function firstDifference(expected: string, actual: string) {
  const a = expected.split("\n");
  const b = actual.split("\n");
  const line = a.findIndex((text, index) => text !== b[index]);
  const index = line === -1 ? a.length : line;
  return `line ${index + 1}: "${a[index] ?? ""}"`;
}

/** Markdown -> the editor's document, or why the visual editor can't open it. */
export async function openDocument(options: OpenDocumentOptions): Promise<OpenDocumentResult> {
  const { markdown } = options;
  const tree = await parseDocumentMarkdown(markdown);
  const converted = comarkToTiptap({ nodes: tree.nodes });
  if (converted.problems.length > 0) return { ok: false, problems: converted.problems };
  let content: JSONContent;
  try {
    const node = documentSchema().nodeFromJSON(converted.content);
    node.check();
    content = node.toJSON() as JSONContent;
  } catch (error) {
    return { ok: false, problems: [`the editor can't hold this lesson's structure (${error instanceof Error ? error.message : String(error)})`] };
  }
  const back = await documentToMarkdown({ doc: content });
  if (!back.ok) return back;
  if (back.markdown !== markdown) return { ok: false, problems: [`the visual editor would change ${firstDifference(markdown, back.markdown)}`] };
  return { ok: true, content };
}

/** `block` is the 1-based top-level block a refusal names (a save that would change it), so the editor can mark it. */
export type DocumentToMarkdownResult = { ok: true; markdown: string } | { ok: false; problems: string[]; block?: number };

export interface DocumentToMarkdownOptions {
  /** The editor's document (editor.getJSON()). */
  doc: JSONContent;
}

/** A document in the schema's own JSON form (default attributes filled in, text joined), for comparing two. */
function schemaJson(doc: JSONContent) {
  return documentSchema().nodeFromJSON(doc).toJSON() as JSONContent;
}

/** A block's text, shortened, to point the author at it. */
function blockText(node: JSONContent | undefined): string {
  if (!node) return "";
  if (node.text !== undefined) return node.text;
  if (node.type === "hardBreak") return " ";
  const inline = node.type === "paragraph" || node.type === "heading";
  return (node.content ?? []).map(blockText).join(inline ? "" : " ").replace(/\s+/g, " ").trim();
}

/** The first top-level block where two documents differ, for the reason shown to the author. */
function firstBlockDifference(expected: JSONContent, actual: JSONContent) {
  const a = expected.content ?? [];
  const b = actual.content ?? [];
  const index = a.findIndex((block, at) => JSON.stringify(block) !== JSON.stringify(b[at]));
  const at = index === -1 ? a.length : index;
  const text = blockText(a[at] ?? b[at]);
  return { block: at + 1, label: `block ${at + 1}${text === "" ? "" : ` ("${text.length > 60 ? `${text.slice(0, 57)}...` : text}")`}` };
}

/** The editor's document -> Markdown to save, or what has no Markdown form or wouldn't come back the same. */
export async function documentToMarkdown(options: DocumentToMarkdownOptions): Promise<DocumentToMarkdownResult> {
  const { doc: editorDoc } = options;
  const doc = normalizeDocument({ doc: editorDoc });
  const { nodes, problems } = tiptapToComark({ doc });
  if (problems.length > 0) return { ok: false, problems };
  const markdown = await writeDocumentMarkdown(nodes);
  // Read back: the Markdown must open as the same document, or the save would change what the author sees.
  const back = comarkToTiptap({ nodes: (await parseDocumentMarkdown(markdown)).nodes });
  let expected: JSONContent;
  let actual: JSONContent;
  try {
    expected = schemaJson(doc);
    actual = schemaJson(back.content);
  } catch (error) {
    return { ok: false, problems: [`the editor's document doesn't fit its schema (${error instanceof Error ? error.message : String(error)})`] };
  }
  if (back.problems.length > 0 || JSON.stringify(expected) !== JSON.stringify(actual)) {
    const { block, label } = firstBlockDifference(expected, actual);
    // The block number counts the normalized document; the editor's own list may hold empty paragraphs the save dropped.
    const editorIndex = keptBlockIndexes({ doc: editorDoc })[block - 1];
    return { ok: false, problems: [`saving would change ${label}`], ...(editorIndex === undefined ? {} : { block: editorIndex + 1 }) };
  }
  return { ok: true, markdown };
}
