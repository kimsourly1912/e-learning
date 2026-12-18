import type { JSONContent } from "@tiptap/core";

// The editor's document in the shape Markdown can hold (M17, decision 0051). Before a save, documentToMarkdown takes
// out what has no Markdown form but nothing the author would miss, so the save writes it cleanly and the read-back
// check (open-document.ts) compares like with like:
// - line breaks at the start or end of a paragraph or heading, and all but one of breaks in a row (Markdown would
//   write them as the text ":br" or "<br>"), and marks on a line break (a break has no bold of its own);
// - spaces at the start or end of a line, and spaces at the edge of bold, italic or strikethrough text, which move
//   outside it (`** b **` isn't bold in Markdown);
// - empty paragraphs and headings (Markdown has none), keeping one empty paragraph in a container that would
//   otherwise be empty, as comarkToTiptap opens it;
// - a list with an item of two paragraphs is loose, as Markdown writes it;
// - an image's missing description becomes "", so the server reports it as missing.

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

function markTypes(node: JSONContent | undefined) {
  return new Set((node?.marks ?? []).map((mark) => mark.type));
}

function text(value: string, marks: readonly Mark[]): JSONContent {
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
    if (node.text.trim() === "") return [text(node.text, marks.filter((mark) => !openHere.has(mark.type) && !closeHere.has(mark.type)))];
    const lead = openHere.size > 0 ? (LEADING_SPACE.exec(node.text)?.[0] ?? "") : "";
    const trail = closeHere.size > 0 ? (TRAILING_SPACE.exec(node.text)?.[0] ?? "") : "";
    const middle = node.text.slice(lead.length, node.text.length - trail.length);
    return [
      ...(lead ? [text(lead, marks.filter((mark) => !openHere.has(mark.type)))] : []),
      text(middle, marks),
      ...(trail ? [text(trail, marks.filter((mark) => !closeHere.has(mark.type)))] : []),
    ];
  });
}

/** Trims spaces at the start and end of each line (the block's edges and the line breaks), outside inline code. */
function trimLines(content: readonly JSONContent[]): JSONContent[] {
  const out = content.map((node, index) => {
    if (node.type !== "text" || markTypes(node).has("code")) return node;
    let value = node.text ?? "";
    if (index === 0 || content[index - 1]?.type === "hardBreak") value = value.replace(LEADING_SPACE, "");
    if (index === content.length - 1 || content[index + 1]?.type === "hardBreak") value = value.replace(TRAILING_SPACE, "");
    return { ...node, text: value };
  });
  return out.filter((node) => node.type !== "text" || node.text !== "");
}

/** Line breaks: no marks, none at the edges, one where several sit in a row. */
function cleanBreaks(content: readonly JSONContent[]): JSONContent[] {
  const out: JSONContent[] = [];
  for (const node of content) {
    if (node.type === "hardBreak") {
      if (out.length > 0 && out.at(-1)?.type !== "hardBreak") out.push({ type: "hardBreak" });
      continue;
    }
    if (node.type === "image" && node.attrs?.alt == null) out.push({ ...node, attrs: { ...node.attrs, alt: "" } });
    else out.push(node);
  }
  while (out.at(-1)?.type === "hardBreak") out.pop();
  return out;
}

function inlineContent(content: readonly JSONContent[]): JSONContent[] {
  // Trimming can leave a break at an edge again, so breaks are cleaned last.
  return cleanBreaks(trimLines(moveEdgeSpaces(cleanBreaks(content))));
}

function normalizeNode(node: JSONContent): JSONContent {
  const { content, ...rest } = node;
  if (content === undefined) return node.type === "doc" ? { ...rest, content: [{ type: "paragraph" }] } : node;
  if (node.type !== undefined && TEXT_BLOCKS.has(node.type)) {
    const inline = inlineContent(content);
    return inline.length > 0 ? { ...rest, content: inline } : rest;
  }
  const children = content.map(normalizeNode);
  if (node.type !== undefined && KEEP_EMPTY.has(node.type)) return { ...rest, content: children };
  const kept = children.filter((child) => !isEmptyTextBlock(child));
  if (kept.length === 0 && (children.length > 0 || node.type === "doc")) return { ...rest, content: [{ type: "paragraph" }] };
  if (node.type !== undefined && LISTS.has(node.type) && kept.some((item) => (item.content ?? []).filter((child) => child.type === "paragraph").length > 1)) {
    return { ...rest, attrs: { ...rest.attrs, tight: false }, content: kept };
  }
  return { ...rest, content: kept };
}

export interface NormalizeDocumentOptions {
  /** The editor's document (editor.getJSON()). */
  doc: JSONContent;
}

/** The editor's document without what Markdown can't hold and nobody would miss (see the file comment). */
export function normalizeDocument(options: NormalizeDocumentOptions): JSONContent {
  const { doc } = options;
  return normalizeNode(doc);
}

/**
 * The positions, in the editor's document, of its top-level blocks that normalizeDocument keeps (it drops the empty
 * paragraphs and headings). A block number in the normalized document maps back to the editor's with this list.
 */
export function keptBlockIndexes(options: NormalizeDocumentOptions) {
  const { doc } = options;
  return (doc.content ?? []).flatMap((child, index) => (isEmptyTextBlock(normalizeNode(child)) ? [] : [index]));
}
