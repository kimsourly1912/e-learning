import type { JSONContent } from "@tiptap/core";
import { INSERTABLE_BLOCKS } from "#shared/documents/blocks";
import { parseDocumentMarkdown } from "#shared/documents/markdown";
import { comarkToTiptap } from "./comark-to-tiptap";

// The visual editor's slash menu (M17), one item per insertable catalog block, in catalog order. An item inserts its
// block's Markdown snippet, converted like a stored lesson, so the menu never adds what a save would refuse (a test
// runs every snippet through the allowlist). The image item has no snippet: part B opens the upload instead.

export interface SlashItem {
  id: string;
  label: string;
  icon: string;
  keywords: readonly string[];
  /** Markdown to insert; undefined for the image upload. */
  snippet?: string;
}

export const SLASH_ITEMS: readonly SlashItem[] = INSERTABLE_BLOCKS.map((block) => ({
  id: block.id,
  label: block.label,
  icon: block.insert!.icon,
  keywords: block.insert!.keywords,
  snippet: block.insert!.snippet,
}));

/** The blocks a slash item inserts (editor.commands.insertContent), or problems if its snippet doesn't convert. */
export async function slashItemContent(item: SlashItem): Promise<{ content: JSONContent[]; problems: string[] }> {
  if (item.snippet === undefined) return { content: [], problems: [] };
  const tree = await parseDocumentMarkdown(item.snippet);
  const { content, problems } = comarkToTiptap({ nodes: tree.nodes });
  return { content: content.content ?? [], problems };
}
