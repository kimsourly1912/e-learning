import type { JSONContent } from "@tiptap/core";
import { parseDocumentMarkdown, writeDocumentMarkdown } from "#shared/documents/markdown";
import { comarkToTiptap, documentSchema, tiptapToComark } from "../../../app/features/documents/editor/index.ts";

// One visual-editor round trip, step by step, so a failure says which step lost what:
// canonical Markdown -> Comark tree -> TipTap JSON -> checked by TipTap's schema -> tree -> Markdown.

export interface RoundTrip {
  /** Problems from comarkToTiptap (the unknown-block guard). */
  toEditor: string[];
  /** The schema's error, if the JSON doesn't fit the editor's schema. */
  schema?: string;
  /** Problems from tiptapToComark. */
  toMarkdown: string[];
  /** The Markdown written back. */
  markdown?: string;
  json?: JSONContent;
}

export async function roundTrip(canonical: string): Promise<RoundTrip> {
  const tree = await parseDocumentMarkdown(canonical);
  const toEditor = comarkToTiptap({ nodes: tree.nodes });
  if (toEditor.problems.length > 0) return { toEditor: toEditor.problems, toMarkdown: [] };
  let json: JSONContent;
  try {
    const node = documentSchema().nodeFromJSON(toEditor.content);
    node.check();
    json = node.toJSON() as JSONContent;
  } catch (error) {
    return { toEditor: [], schema: String(error), toMarkdown: [] };
  }
  const back = tiptapToComark({ doc: json });
  return { toEditor: [], toMarkdown: back.problems, markdown: await writeDocumentMarkdown(back.nodes), json };
}
