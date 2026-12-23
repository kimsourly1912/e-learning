import type { JSONContent } from "@tiptap/core";
import { checkField } from "./block-fields";
import { IMAGE_ALT_PLACEHOLDER } from "#shared/documents";
import { DEFAULT_ALT } from "./image-uploads";
import { hasTableLook } from "./tiptap-to-comark";

// The editor's document in the shape Markdown can hold (M17, decision 0051). Before a save, documentToMarkdown takes
// out what has no Markdown form but nothing the author would miss, so the save writes it cleanly and the read-back
// check (open-document.ts) compares like with like:
// - line breaks at the start or end of a paragraph or heading, and all but one of breaks in a row (Markdown would
//   write them as the text ":br" or "<br>"), and marks on a line break (a break has no bold of its own). A table cell keeps all
//   its breaks: they are written `<br>`;
// - spaces at the start or end of a line, and spaces at the edge of bold, italic or strikethrough text, which move
//   outside it (`** b **` isn't bold in Markdown);
// - empty paragraphs and headings (Markdown has none), keeping one empty paragraph in a container that would
//   otherwise be empty, as comarkToTiptap opens it;
// - task items with nothing in them, and a task list left with none (Markdown would read `- [ ]` back as the text "[ ]");
// - the box of a picture that isn't there yet (image-uploads.ts);
// - a list with an item of two paragraphs, or with a table that has a look, is loose, as Markdown writes it;
// - an image whose description is missing or can't be saved gets a plain one: the author has no field for it (0063).

type Mark = NonNullable<JSONContent["marks"]>[number];

const TEXT_BLOCKS = new Set(["paragraph", "heading"]);
const LISTS = new Set(["bulletList", "orderedList"]);
/** Containers whose empty paragraph stays: a table cell holds exactly one paragraph. */
const KEEP_EMPTY = new Set(["tableCell", "tableHeader"]);
/** Marks Markdown writes with `*`, `_` or `~`, which can't start or end with a space. */
const EMPHASIS = new Set(["bold", "italic", "strike"]);
const LEADING_SPACE = /^[ \t]+/;
const TRAILING_SPACE = /[ \t]+$/;

function isEmptyTextBlock(node: JSONContent) {
  return node.type !== undefined && TEXT_BLOCKS.has(node.type) && (node.content ?? []).length === 0;
}

/** A task item with no text, or a list that had only those. */
function isEmptyTask(node: JSONContent) {
  if (node.type !== undefined && LISTS.has(node.type)) return node.content?.length === 0;
  if (node.type !== "listItem" || typeof node.attrs?.checked !== "boolean") return false;
  return (node.content ?? []).every(isEmptyTextBlock);
}

/** What a save leaves out (checked on a normalized node). */
function isDropped(node: JSONContent) {
  return isEmptyTextBlock(node) || isEmptyTask(node) || node.type === "imageUpload";
}

function markTypes(node: JSONContent | undefined) {
  return new Set((node?.marks ?? []).map((mark) => mark.type));
}

interface TextOptions {
  value: string;
  marks: readonly Mark[];
}

function text(options: TextOptions): JSONContent {
  const { value, marks } = options;
  return marks.length > 0 ? { type: "text", text: value, marks: [...marks] } : { type: "text", text: value };
}

/** Moves the spaces at the edge of an emphasis run outside it: the marks the neighbour doesn't share end there. */
function moveEdgeSpaces(content: readonly JSONContent[]): JSONContent[] {
  return content.flatMap((node, index) => {
    if (node.type !== "text" || !node.text) return [node];
    const marks = node.marks ?? [];
    const endsBefore = markTypes(content[index - 1]);
    const endsAfter = markTypes(content[index + 1]);
    const openHere = new Set(marks.filter((mark) => EMPHASIS.has(mark.type) && !endsBefore.has(mark.type)).map((mark) => mark.type));
    const closeHere = new Set(marks.filter((mark) => EMPHASIS.has(mark.type) && !endsAfter.has(mark.type)).map((mark) => mark.type));
    if (node.text.trim() === "") return [text({
      value: node.text,
      marks: marks.filter((mark) => !openHere.has(mark.type) && !closeHere.has(mark.type)),
    })];
    const lead = openHere.size > 0 ? (LEADING_SPACE.exec(node.text)?.[0] ?? "") : "";
    const trail = closeHere.size > 0 ? (TRAILING_SPACE.exec(node.text)?.[0] ?? "") : "";
    const middle = node.text.slice(lead.length, node.text.length - trail.length);
    return [
      ...(lead ? [text({ value: lead, marks: marks.filter((mark) => !openHere.has(mark.type)) })] : []),
      text({ value: middle, marks }),
      ...(trail ? [text({ value: trail, marks: marks.filter((mark) => !closeHere.has(mark.type)) })] : []),
    ];
  });
}

/**
 * Trims spaces at the start and end of each line (the block's edges and the line breaks), outside inline code. A space
 * beside a break that is in bold the text isn't (`**a<br>** b`) stays: it is what ends the bold. Not when the edges
 * are plain, where no bold ends at a break.
 */
function trimLines(options: { content: readonly JSONContent[]; plainEdges: boolean }): JSONContent[] {
  const { content, plainEdges } = options;
  const out = content.map((node, index) => {
    if (node.type !== "text" || markTypes(node).has("code")) return node;
    let value = node.text ?? "";
    const marks = markTypes(node);
    const isLineEdge = (beside: JSONContent | undefined) => beside === undefined || (beside.type === "hardBreak" && (plainEdges || (beside.marks ?? []).every((mark) => marks.has(mark.type))));
    if (isLineEdge(content[index - 1])) value = value.replace(LEADING_SPACE, "");
    if (isLineEdge(content[index + 1])) value = value.replace(TRAILING_SPACE, "");
    return { ...node, text: value };
  });
  return out.filter((node) => node.type !== "text" || node.text !== "");
}

function describedImage(node: JSONContent): JSONContent {
  const alt: unknown = node.attrs?.alt;
  if (checkField({ node: "image", key: "alt", value: alt }) === null) return node;
  // Too long, or on several lines: keep what fits.
  const line = typeof alt === "string" && alt !== IMAGE_ALT_PLACEHOLDER ? alt.replace(/\s+/g, " ").trim().slice(0, 300).trim() : "";
  return { ...node, attrs: { ...node.attrs, alt: line || DEFAULT_ALT } };
}

interface CanEndMarkOptions {
  content: readonly JSONContent[];
  /** The break at the edge of the mark. */
  at: number;
  step: -1 | 1;
}

/** Whether bold, italic or strikethrough can end between a break and what is beside it: Markdown needs a space or a sign there. */
function canEndMark(options: CanEndMarkOptions) {
  const { content, at, step } = options;
  const beside = content[at + step];
  if (beside === undefined) return true;
  if (beside.type === "text") {
    const value = beside.text ?? "";
    // Only spaces, before another break: they are trimmed.
    if (value.trim() === "") return content[at + 2 * step]?.type !== "hardBreak";
    if (/\s/.test(step === 1 ? value[0]! : value.at(-1)!)) return true;
    if (!(step === 1 ? /^\p{P}/u : /\p{P}$/u).test(value)) return false;
  }
  // A mark that starts right there would run into this one: `**a<br>***b*`.
  const marks = markTypes(content[at]);
  return [...markTypes(beside)].every((type) => !EMPHASIS.has(type) || marks.has(type));
}

/**
 * In a table cell every line break is written `<br>`, so blank lines stay. A break in bold text stays bold, at its edge
 * too (`**a<br>**`) where Markdown can hold that; elsewhere, and when the edges are plain, the bold ends before it.
 */
function cellBreaks(options: { content: readonly JSONContent[]; plainEdges: boolean }): JSONContent[] {
  const { content, plainEdges } = options;
  return content.map((node, index) => {
    if (node.type === "image") return describedImage(node);
    if (node.type !== "hardBreak") return node;
    const marks = (node.marks ?? []).filter((mark) => ([-1, 1] as const).every((step) => {
      const continues = (content[index + step]?.marks ?? []).some((each) => JSON.stringify(each) === JSON.stringify(mark));
      if (continues || plainEdges) return continues;
      return !EMPHASIS.has(mark.type) || canEndMark({ content, at: index, step });
    }));
    return marks.length > 0 ? { type: "hardBreak", marks } : { type: "hardBreak" };
  });
}

/** Line breaks: no marks, none at the edges, one where several sit in a row. */
function cleanBreaks(content: readonly JSONContent[]): JSONContent[] {
  const out: JSONContent[] = [];
  for (const node of content) {
    if (node.type === "hardBreak") {
      if (out.length > 0 && out.at(-1)?.type !== "hardBreak") out.push({ type: "hardBreak" });
      continue;
    }
    out.push(node.type === "image" ? describedImage(node) : node);
  }
  while (out.at(-1)?.type === "hardBreak") out.pop();
  return out;
}

/**
 * What happens to a space or a cell's line break at the edge of a line, a link or bold text:
 * - `kept`: it stays where it is, as in a file that was written that way (`[a ](...)`, `*<br>*~~<br>~~`);
 * - `tidy`: spaces are trimmed or move outside, and a break keeps the marks Markdown can hold there;
 * - `plain`: also, no mark starts or ends at a break. For marks that cross there, which Markdown can't write.
 */
export type LineEdges = "kept" | "tidy" | "plain";

function inlineContent(options: { content: readonly JSONContent[]; inCell: boolean; edges: LineEdges }): JSONContent[] {
  const { content, inCell, edges } = options;
  if (edges === "kept") return inCell ? content.map((node) => (node.type === "image" ? describedImage(node) : node)) : cleanBreaks(content);
  const plainEdges = edges === "plain";
  const spaced = inCell ? moveEdgeSpaces(content) : [];
  if (inCell && plainEdges) return cellBreaks({ content: trimLines({ content: spaced, plainEdges }), plainEdges });
  if (inCell) return trimLines({ content: cellBreaks({ content: spaced, plainEdges }), plainEdges });
  // Trimming can leave a break at an edge again, so breaks are cleaned last.
  return cleanBreaks(trimLines({ content: moveEdgeSpaces(cleanBreaks(content)), plainEdges }));
}

/** Whether an item makes its list loose: it has two paragraphs, or a table written as `::table` (one with a look). */
function isLooseItem(item: JSONContent) {
  const children = item.content ?? [];
  return children.filter((child) => child.type === "paragraph").length > 1 || children.some(hasTableLook);
}

interface NormalizeNodeOptions {
  node: JSONContent;
  /** The node is a table cell's paragraph. */
  inCell?: boolean;
  edges?: LineEdges;
}

function normalizeNode(options: NormalizeNodeOptions): JSONContent {
  const { node, inCell = false, edges = "tidy" } = options;
  const { content, ...rest } = node;
  if (content === undefined) return node.type === "doc" ? { ...rest, content: [{ type: "paragraph" }] } : node;
  if (node.type !== undefined && TEXT_BLOCKS.has(node.type)) {
    const inline = inlineContent({ content, inCell, edges });
    return inline.length > 0 ? { ...rest, content: inline } : rest;
  }
  if (node.type !== undefined && KEEP_EMPTY.has(node.type)) return { ...rest, content: content.map((child) => normalizeNode({ node: child, inCell: true, edges })) };
  const children = content.map((child) => normalizeNode({ node: child, edges }));
  const kept = children.filter((child) => !isDropped(child));
  // A list with no items left is empty, so its parent drops it.
  if (node.type !== undefined && LISTS.has(node.type) && kept.length === 0) return { ...rest, content: [] };
  if (kept.length === 0 && (children.length > 0 || node.type === "doc")) return { ...rest, content: [{ type: "paragraph" }] };
  if (node.type !== undefined && LISTS.has(node.type) && kept.some(isLooseItem)) {
    return { ...rest, attrs: { ...rest.attrs, tight: false }, content: kept };
  }
  return { ...rest, content: kept };
}

export interface NormalizeDocumentOptions {
  /** The editor's document (editor.getJSON()). */
  doc: JSONContent;
  /** Default `tidy`. */
  edges?: LineEdges;
}

/** The editor's document without what Markdown can't hold and nobody would miss (see the file comment). */
export function normalizeDocument(options: NormalizeDocumentOptions): JSONContent {
  const { doc, edges } = options;
  return normalizeNode({ node: doc, edges });
}

/**
 * The positions, in the editor's document, of its top-level blocks that normalizeDocument keeps (it drops the empty
 * paragraphs, headings and task lists). A block number in the normalized document maps back to the editor's with this list.
 */
export function keptBlockIndexes(options: NormalizeDocumentOptions) {
  const { doc } = options;
  return (doc.content ?? []).flatMap((child, index) => (isDropped(normalizeNode({ node: child })) ? [] : [index]));
}
