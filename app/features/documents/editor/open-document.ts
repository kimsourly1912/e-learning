import type { JSONContent } from "@tiptap/core";
import { parseDocumentMarkdown, writeDocumentMarkdown } from "#shared/documents/markdown";
import { canonicalTableProp } from "#shared/documents/table-look";
import { comarkToTiptap } from "./comark-to-tiptap";
import { documentSchema } from "./extensions";
import { keptBlockIndexes, normalizeDocument } from "./normalize-document";
import type { LineEdges } from "./normalize-document";
import { MARK_TAGS, tiptapToComark } from "./tiptap-to-comark";

// The two doors of the visual editor's conversion (M17, decision 0051; every lesson opens since decision 0053).
//
// Opening: parse, convert, check against the editor's schema, convert back, write, and parse that again. The written
// Markdown may be spelled differently (blank lines, `*` for `-`), but its parsed tree, which is what the server checks
// and learners' pages are built from, must equal the stored one. A block that can't come back the same (one the
// converters don't know, or that would change) opens as a locked block: it holds the parsed block exactly and a save
// writes it back as it is, so the author can move or delete it but the editor never changes it. If the lesson still
// wouldn't come back the same block by block, every block is locked. So every lesson opens, and the visual editor can
// never drop or change what an author wrote. A lesson keeps its stored text until the author edits it (a save with no
// changes sends nothing).
//
// Saving: the editor's document back to Markdown, checked the same way in reverse: the written Markdown is read back
// and must give the same document (after normalizeDocument takes out what Markdown can't hold and nobody would miss).
// Otherwise the save is refused with the reason, so a save can never quietly change what the author sees. The server
// then checks it like any save.

/** `locked` counts the blocks the author can't edit here (shown on each, with its reason). */
export type OpenDocumentResult = { ok: true; content: JSONContent; locked: number } | { ok: false; problems: string[] };

export interface OpenDocumentOptions {
  /** The lesson's stored Markdown (document_body), as the server wrote it. */
  markdown: string;
}

type ComarkNodes = Awaited<ReturnType<typeof parseDocumentMarkdown>>["nodes"];

interface SameTreeOptions {
  a: unknown;
  b: unknown;
}

/**
 * The tree with each table's look in one spelling, as the server stores it: the order of its props, colours and dropdowns
 * means nothing, and an author's file can have any.
 */
function withOneTableLook(node: unknown): unknown {
  if (!Array.isArray(node)) return node;
  const [tag, props, ...children] = node as unknown[];
  const same = children.map(withOneTableLook);
  if (tag !== "table" || typeof props !== "object" || props === null) return [tag, props, ...same];
  const look = Object.entries(props).map(([key, value]) => [key, canonicalTableProp({ key, value })] as const);
  return [tag, Object.fromEntries(look.sort(([a], [b]) => (a < b ? -1 : 1))), ...same];
}

const STYLE_TAGS: ReadonlySet<unknown> = new Set(Object.values(MARK_TAGS));

/**
 * The tree with styles and a link around exactly the same text in one order: `**[a](...)**` as `[**a**](...)`. A learner
 * sees the same, and TipTap's marks have no order (decision 0053). One that covers more text than another keeps its place.
 */
function withOneStyleOrder(node: unknown): unknown {
  if (!Array.isArray(node)) return node;
  const around: unknown[][] = [];
  let [tag, props, ...children] = node as unknown[];
  let only = children[0];
  while (STYLE_TAGS.has(tag) && children.length === 1 && Array.isArray(only) && STYLE_TAGS.has(only[0])) {
    around.push([tag, props]);
    [tag, props, ...children] = only as unknown[];
    only = children[0];
  }
  const inside = children.map(withOneStyleOrder);
  if (around.length === 0) return [tag, props, ...inside];
  const [inner, ...outer] = [...around, [tag, props]].sort(([a], [b]) => (String(a) < String(b) ? -1 : 1));
  return outer.reduce((content, each) => [...each, content], [...inner!, ...inside]);
}

/** Two parsed documents hold the same content: the same elements, props and text, in the same order. */
function sameTree(options: SameTreeOptions) {
  const { a, b } = options;
  const text = (tree: unknown) => JSON.stringify(Array.isArray(tree) ? tree.map((node) => withOneStyleOrder(withOneTableLook(node))) : tree);
  return text(a) === text(b);
}

interface OpenNodesOptions {
  nodes: ComarkNodes;
  locked?: ReadonlyMap<number, string>;
}

/** Opens `nodes`, with the blocks in `locked` kept as they are, when the result gives back the same tree. */
async function openNodes(options: OpenNodesOptions): Promise<OpenDocumentResult> {
  const { nodes, locked } = options;
  const converted = comarkToTiptap({ nodes, locked });
  if (converted.problems.length > 0) return { ok: false, problems: converted.problems };
  let content: JSONContent;
  try {
    const node = documentSchema().nodeFromJSON(converted.content);
    node.check();
    content = node.toJSON() as JSONContent;
  } catch (error) {
    return { ok: false, problems: [`the editor can't hold this part (${error instanceof Error ? error.message : String(error)})`] };
  }
  const opened = { ok: true as const, content, locked: locked?.size ?? 0 };
  const back = await tidyMarkdown({ doc: content });
  if (back.ok && (await isWrittenAs({ nodes, markdown: back.markdown }))) return opened;
  // A space or a line break at an edge that tidying would move: it stays as it is, unless an edit beside it needs the
  // tidying. That must work too, or the edit couldn't be saved.
  const kept = await writeAndReadBack({ doc: content, edges: "kept" });
  if (kept.ok && (await isWrittenAs({ nodes, markdown: kept.markdown })) && (await writeAndReadBack({ doc: content, edges: "plain" })).ok) return opened;
  return back.ok ? { ok: false, problems: ["the visual editor would change how it is written"] } : back;
}

async function isWrittenAs(options: { nodes: ComarkNodes; markdown: string }) {
  const { nodes, markdown } = options;
  return sameTree({ a: nodes, b: (await parseDocumentMarkdown(markdown)).nodes });
}

/** Markdown -> the editor's document. Every lesson opens; what can't be edited here is locked, never changed. */
export async function openDocument(options: OpenDocumentOptions): Promise<OpenDocumentResult> {
  const { markdown } = options;
  const { nodes } = await parseDocumentMarkdown(markdown);
  const whole = await openNodes({ nodes });
  if (whole.ok) return whole;

  // Block by block: each top-level block that opens alone stays editable; the others are locked with their reason.
  const locked = new Map<number, string>();
  for (const [index, node] of nodes.entries()) {
    const alone = await openNodes({ nodes: [node] });
    if (!alone.ok) locked.set(index, alone.problems[0] ?? "the visual editor can't show this part");
  }
  if (locked.size > 0) {
    const mixed = await openNodes({ nodes, locked });
    if (mixed.ok) return mixed;
  }

  // The blocks open alone but not together (or the mix still wouldn't come back the same): lock every block. A lesson
  // that isn't edited is never written again, so it can't change.
  const all = new Map(nodes.map((_, index) => [index, whole.problems[0] ?? "the visual editor can't show this part"]));
  const content = comarkToTiptap({ nodes, locked: all }).content;
  return { ok: true, content: documentSchema().nodeFromJSON(content).toJSON() as JSONContent, locked: all.size };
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

interface FirstBlockDifferenceOptions {
  expected: JSONContent;
  actual: JSONContent;
}

/** The first top-level block where two documents differ, for the reason shown to the author. */
function firstBlockDifference(options: FirstBlockDifferenceOptions) {
  const { expected, actual } = options;
  const a = expected.content ?? [];
  const b = actual.content ?? [];
  const index = a.findIndex((block, at) => JSON.stringify(block) !== JSON.stringify(b[at]));
  const at = index === -1 ? a.length : index;
  const text = blockText(a[at] ?? b[at]);
  return { block: at + 1, label: `block ${at + 1}${text === "" ? "" : ` ("${text.length > 60 ? `${text.slice(0, 57)}...` : text}")`}` };
}

/**
 * The editor's document -> Markdown to save, or what has no Markdown form or wouldn't come back the same. Spaces and line
 * breaks at the edges are written as they are when Markdown can hold them all, and tidied when it can't (LineEdges).
 */
export async function documentToMarkdown(options: DocumentToMarkdownOptions): Promise<DocumentToMarkdownResult> {
  const { doc } = options;
  const kept = await writeAndReadBack({ doc, edges: "kept" });
  return kept.ok ? kept : tidyMarkdown({ doc });
}

async function tidyMarkdown(options: DocumentToMarkdownOptions): Promise<DocumentToMarkdownResult> {
  const { doc } = options;
  const tidy = await writeAndReadBack({ doc, edges: "tidy" });
  if (tidy.ok) return tidy;
  const plain = await writeAndReadBack({ doc, edges: "plain" });
  return plain.ok ? plain : tidy;
}

async function writeAndReadBack(options: { doc: JSONContent; edges: LineEdges }): Promise<DocumentToMarkdownResult> {
  const { doc: editorDoc, edges } = options;
  const doc = normalizeDocument({ doc: editorDoc, edges });
  const { nodes, problems } = tiptapToComark({ doc });
  if (problems.length > 0) return { ok: false, problems };
  const markdown = await writeDocumentMarkdown(nodes);
  // Read back: the Markdown must open as the same document, or the save would change what the author sees.
  // A locked block is read back as the same locked block, so it compares by its exact parsed nodes.
  const locked = new Map((doc.content ?? []).flatMap((block, index) => (block.type === "lockedBlock" ? [[index, String(block.attrs?.reason ?? "")] as const] : [])));
  const back = comarkToTiptap({ nodes: (await parseDocumentMarkdown(markdown)).nodes, locked });
  let expected: JSONContent;
  let actual: JSONContent;
  try {
    expected = schemaJson(doc);
    actual = schemaJson(back.content);
  } catch (error) {
    return { ok: false, problems: [`the editor's document doesn't fit its schema (${error instanceof Error ? error.message : String(error)})`] };
  }
  if (back.problems.length > 0 || JSON.stringify(expected) !== JSON.stringify(actual)) {
    const { block, label } = firstBlockDifference({ expected, actual });
    // The block number counts the normalized document; the editor's own list may hold empty paragraphs the save dropped.
    const editorIndex = keptBlockIndexes({ doc: editorDoc })[block - 1];
    return { ok: false, problems: [`saving would change ${label}`], ...(editorIndex === undefined ? {} : { block: editorIndex + 1 }) };
  }
  return { ok: true, markdown };
}
