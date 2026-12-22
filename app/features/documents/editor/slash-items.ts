import type { JSONContent } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { cursorAfter } from "./cursor-after";
import type { Transaction } from "@tiptap/pm/state";
import { INSERTABLE_BLOCKS, INSERT_GROUPS } from "#shared/documents/blocks";
import type { InsertGroup } from "#shared/documents/blocks";
import { parseDocumentMarkdown } from "#shared/documents/markdown";
import { blockFields } from "./block-fields";
import { comarkToTiptap } from "./comark-to-tiptap";

// The visual editor's slash menu (M17), one item per insertable catalog block, in catalog order. An item inserts its
// block's Markdown snippet, converted like a stored lesson and then blanked: the snippet's words are the example on the
// public lesson format page, and an author starts from an empty block. A required field (a tab's label, a video's id)
// starts empty too and says so. A starter (a flowchart to change, not to write) keeps its words. The image item has no snippet: the editor opens the upload instead.

export interface SlashItem {
  id: string;
  group: InsertGroup;
  label: string;
  icon: string;
  keywords: readonly string[];
  /** The block's example Markdown, inserted without its words; undefined for the image upload. */
  snippet?: string;
  /** Inserted with its words (`BlockInsert.starter`). */
  starter: boolean;
}

export const SLASH_ITEMS: readonly SlashItem[] = INSERTABLE_BLOCKS.map((block) => ({
  id: block.id,
  group: block.insert!.group,
  label: block.label,
  icon: block.insert!.icon,
  keywords: block.insert!.keywords,
  snippet: block.insert!.snippet,
  starter: block.insert!.starter ?? false,
}));

/** The same items for the toolbar: one dropdown per group, in the groups' order. */
export function toolbarGroups(items: readonly SlashItem[]) {
  return INSERT_GROUPS.map((group) => ({ ...group, items: items.filter((item) => item.group === group.id) })).filter((group) => group.items.length > 0);
}

/** Their example shows two of a kind; a new one starts with one. */
const STARTS_WITH_ONE = new Set(["bulletList", "orderedList", "steps"]);

/** A node's attributes without the example's values. A choice stays (a step's heading level, a video's provider), but
 * a code block's language only when it makes the block a diagram. */
function blankAttrs(node: JSONContent) {
  const attrs = { ...node.attrs };
  for (const field of blockFields(node.type ?? "")) {
    const kept = field.kind === "choice" && (node.type !== "codeBlock" || attrs[field.key] === "mermaid");
    if (!kept) attrs[field.key] = null;
  }
  return attrs;
}

/** The same block with no text in it: its structure (cells, tabs, one list item) stays. */
function blankNode(node: JSONContent): JSONContent {
  const { content, ...rest } = node;
  const blank = node.attrs ? { ...rest, attrs: blankAttrs(node) } : rest;
  const children = (content ?? []).filter((child) => child.type !== "text").map(blankNode);
  if (children.length === 0) return blank;
  return { ...blank, content: STARTS_WITH_ONE.has(node.type ?? "") ? children.slice(0, 1) : children };
}

/**
 * After an insert (the transaction's last step): the cursor goes to the first empty line of what was inserted, or, when
 * it has none (a starter diagram), after it, so the block shows as the learner will see it.
 */
export function selectInserted(tr: Transaction) {
  const step = tr.steps.at(-1);
  if (!step) return;
  let target: number | undefined;
  let inserted: number | undefined;
  step.getMap().forEach((_oldStart, _oldEnd, start, end) => {
    tr.doc.nodesBetween(start, end, (node, pos) => {
      if (inserted === undefined && node.type.name === "codeBlock" && node.textContent !== "") inserted = pos + node.nodeSize;
      if (target === undefined && pos >= start && node.isTextblock && node.content.size === 0) target = pos + 1;
      return target === undefined;
    });
  });
  if (target !== undefined) tr.setSelection(TextSelection.create(tr.doc, target));
  else if (inserted !== undefined) cursorAfter({ tr, end: inserted });
}

/** The blocks a slash item inserts, blank unless it is a starter (editor.commands.insertContent), or problems if its snippet doesn't convert. */
export async function slashItemContent(item: SlashItem): Promise<{ content: JSONContent[]; problems: string[] }> {
  if (item.snippet === undefined) return { content: [], problems: [] };
  const tree = await parseDocumentMarkdown(item.snippet);
  const { content, problems } = comarkToTiptap({ nodes: tree.nodes });
  const blocks = content.content ?? [];
  return { content: item.starter ? blocks : blocks.map(blankNode), problems };
}
