import type { JSONContent } from "@tiptap/core";
import { parseDocumentMarkdown, writeDocumentMarkdown } from "#shared/documents/markdown";
import { comarkToTiptap } from "./comark-to-tiptap";
import { documentSchema } from "./extensions";
import { tiptapToComark } from "./tiptap-to-comark";

// The two doors of the visual editor's conversion (M17, decision 0051).
//
// Opening: the stored Markdown is the server's canonical form. The editor opens it only when it can give it back
// unchanged: parse, convert, check against the editor's schema, convert back, write, and compare with the stored text
// byte for byte. Anything the converters don't know, or any difference, keeps the lesson in the Markdown text box with
// the reason. So the visual editor can never drop or quietly rewrite what an author wrote.
//
// Saving: the editor's document back to Markdown. The server checks it like any save.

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

export type DocumentToMarkdownResult = { ok: true; markdown: string } | { ok: false; problems: string[] };

export interface DocumentToMarkdownOptions {
  /** The editor's document (editor.getJSON()). */
  doc: JSONContent;
}

/** The editor's document -> Markdown to save, or what has no Markdown form. */
export async function documentToMarkdown(options: DocumentToMarkdownOptions): Promise<DocumentToMarkdownResult> {
  const { doc } = options;
  const { nodes, problems } = tiptapToComark({ doc });
  if (problems.length > 0) return { ok: false, problems };
  return { ok: true, markdown: await writeDocumentMarkdown(nodes) };
}
