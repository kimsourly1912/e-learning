import { COMPONENT_BLOCKS } from "./components";
import { MARKDOWN_BLOCKS } from "./markdown-blocks";
import type { BlockElement, DocumentBlock } from "./types";

// The block catalog (M17, decision 0051): one plain-data entry per block a document lesson can hold. The server's
// allowlist, and the visual editor (schema, converters, slash menu, toolbar, props form)
// all read it, so a block is added in one place. How to add one: docs/markdown-lessons.md, "How to add a block".

export { INSERT_GROUPS } from "./types";
export type { BlockElement, BlockInsert, BlockProp, DocumentBlock, InsertGroup } from "./types";
export { ALIGN_STYLES, STEP_LEVELS, VIDEO_ID_PATTERNS, VIDEO_PROVIDERS } from "./props";

export const DOCUMENT_BLOCKS: readonly DocumentBlock[] = [...MARKDOWN_BLOCKS, ...COMPONENT_BLOCKS];

/** Every element the catalog allows, by tag. Each tag belongs to exactly one block (a test checks it). */
export const DOCUMENT_ELEMENTS: ReadonlyMap<string, BlockElement> = new Map(
  DOCUMENT_BLOCKS.flatMap((block) => block.elements.map((element) => [element.tag, element] as const)),
);

/** The blocks the author can add, in menu order. */
export const INSERTABLE_BLOCKS = DOCUMENT_BLOCKS.filter((block) => block.insert !== undefined);
