import { INSERTABLE_BLOCKS } from "#shared/documents/blocks";

// Ready snippets the Markdown text box's Insert menu puts into the Markdown (M15), read from the block catalog (M17).
// A server test runs each one through the same allowlist a save uses: the menu never offers text the server would
// refuse or rewrite.

export interface DocumentSnippetItem {
  id: string;
  label: string;
  icon: string;
  /** Ends with a newline. The words in it are placeholders the author types over. */
  snippet: string;
}

export const DOCUMENT_SNIPPET_ITEMS: readonly DocumentSnippetItem[] = INSERTABLE_BLOCKS.flatMap((block) =>
  block.insert?.textMenu && block.insert.snippet
    ? [{ id: block.id, label: block.label, icon: block.insert.icon, snippet: block.insert.snippet }]
    : [],
);
