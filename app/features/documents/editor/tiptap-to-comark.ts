import type { JSONContent } from "@tiptap/core";
import type { Node as ComarkNode } from "comark";
import { writeTableDropdowns, writeTableFills, writeTableWidths } from "#shared/documents/table-look";
import type { TableColor, TableOption } from "#shared/documents/table-look";
import { componentElements } from "./extensions";

// TipTap JSON -> Comark tree (M17, decision 0051): the way back from comarkToTiptap. A save writes the tree with
// writeDocumentMarkdown (#shared/documents/markdown), Comark's own writer, so the server gets Markdown in the same form
// it stores. The server still checks every save; this only rebuilds the shape Comark's parser gives, so an unchanged
// lesson is written back byte for byte (the round-trip tests prove it).

type ElementNode = [string, Record<string, unknown>, ...ComarkNode[]];
type Mark = NonNullable<JSONContent["marks"]>[number];

interface State {
  problems: Set<string>;
}

const COMPONENTS = new Map(componentElements().map((element) => [element.node, element]));

/** The marks that become elements around text, outer first when two cover the same text. Code is always innermost. */
export const MARK_TAGS: Readonly<Record<string, string>> = { link: "a", bold: "strong", italic: "em", strike: "del" };
const MARK_ORDER = Object.keys(MARK_TAGS);

interface ReportOptions {
  state: State;
  problem: string;
}

function report(options: ReportOptions) {
  const { state, problem } = options;
  state.problems.add(problem);
}

/** One piece of inline content with the marks still to place around it. */
interface InlineItem {
  node: ComarkNode;
  marks: Mark[];
}

interface SameMarkOptions {
  a: Mark;
  b: Mark;
}

function sameMark(options: SameMarkOptions) {
  const { a, b } = options;
  return a.type === b.type && (a.type !== "link" || a.attrs?.href === b.attrs?.href);
}

interface InlineItemsOptions {
  content: readonly JSONContent[];
  state: State;
}

function inlineItems(options: InlineItemsOptions): InlineItem[] {
  const { content, state } = options;
  const items: InlineItem[] = [];
  for (const node of content) {
    const marks = (node.marks ?? []).filter((mark) => {
      if (mark.type === "code" || Object.hasOwn(MARK_TAGS, mark.type)) return true;
      report({ state, problem: `the "${mark.type}" mark has no Markdown form` });
      return false;
    });
    const outer = marks.filter((mark) => mark.type !== "code");
    if (node.type === "text") {
      const value = node.text ?? "";
      items.push({ node: marks.some((mark) => mark.type === "code") ? ["code", {}, value] : value, marks: outer });
    } else if (node.type === "hardBreak") items.push({ node: ["br", {}], marks: outer });
    else if (node.type === "image") items.push({ node: image(node), marks: outer });
    else report({ state, problem: `"${node.type}" can't sit inside text` });
  }
  return items;
}

function image(node: JSONContent): ElementNode {
  const props: Record<string, unknown> = { src: node.attrs?.src };
  if (node.attrs?.title != null) props.title = node.attrs.title;
  if (node.attrs?.width != null) props.width = node.attrs.width;
  props.alt = node.attrs?.alt ?? "";
  return ["img", props];
}

interface RunLengthOptions {
  items: readonly InlineItem[];
  start: number;
  mark: Mark;
}

/** How many items from `start` on carry `mark`. */
function runLength(options: RunLengthOptions) {
  const { items, start, mark } = options;
  let end = start;
  while (end < items.length && items[end]!.marks.some((each) => sameMark({ a: each, b: mark }))) end += 1;
  return end - start;
}

/**
 * Rebuilds nested mark elements from TipTap's flat marks: at each point the mark that covers the longest run of
 * text opens first, so `**a *b* c**` stays bold around italic. Two marks over exactly the same text have no order in
 * TipTap; they open in MARK_ORDER (link outside bold outside italic outside strike).
 */
function nest(items: readonly InlineItem[]): ComarkNode[] {
  const out: ComarkNode[] = [];
  let index = 0;
  while (index < items.length) {
    const item = items[index]!;
    let best: { mark: Mark; length: number } | undefined;
    for (const type of MARK_ORDER) {
      const mark = item.marks.find((each) => each.type === type);
      if (!mark) continue;
      const length = runLength({ items, start: index, mark });
      if (!best || length > best.length) best = { mark, length };
    }
    if (!best) {
      out.push(item.node);
      index += 1;
      continue;
    }
    const { mark, length } = best;
    const inner = items.slice(index, index + length).map((each) => ({ ...each, marks: each.marks.filter((other) => !sameMark({
      a: other,
      b: mark,
    })) }));
    out.push([MARK_TAGS[mark.type]!, mark.type === "link" ? { href: mark.attrs?.href } : {}, ...nest(inner)]);
    index += length;
  }
  return mergeText(out);
}

function mergeText(nodes: ComarkNode[]) {
  const out: ComarkNode[] = [];
  for (const node of nodes) {
    const last = out.at(-1);
    if (typeof node === "string" && typeof last === "string") out[out.length - 1] = last + node;
    else out.push(node);
  }
  return out;
}

interface InlineOptions {
  content: readonly JSONContent[] | undefined;
  state: State;
}

function inline(options: InlineOptions): ComarkNode[] {
  const { content, state } = options;
  return nest(inlineItems({ content: content ?? [], state }));
}

function isParagraph(node: ComarkNode): node is ElementNode {
  return Array.isArray(node) && node[0] === "p";
}

/** A container's only paragraph is written without the paragraph, as Comark's parser gives it. */
function unwrapSole(nodes: ComarkNode[]): ComarkNode[] {
  const [only] = nodes;
  return nodes.length === 1 && only !== undefined && isParagraph(only) ? (only.slice(2) as ComarkNode[]) : nodes;
}

interface BlocksOptions {
  content: readonly JSONContent[] | undefined;
  state: State;
}

function blocks(options: BlocksOptions): ComarkNode[] {
  const { content, state } = options;
  return (content ?? []).flatMap((node) => block({ node, state }));
}

interface ContainerChildrenOptions {
  content: readonly JSONContent[] | undefined;
  state: State;
}

/** Blocks inside a container. Empty paragraphs are dropped: Markdown has no empty paragraph. */
function containerChildren(options: ContainerChildrenOptions) {
  const { content, state } = options;
  return unwrapSole(blocks({ content, state }));
}

interface ListItemOptions {
  node: JSONContent;
  tight: boolean;
  state: State;
}

function listItem(options: ListItemOptions): ElementNode {
  const { node, tight, state } = options;
  let children = blocks({ content: node.content, state });
  const paragraphs = children.filter(isParagraph).length;
  // A tight list writes its items' text without paragraphs; an item with two paragraphs makes the list loose.
  if (tight || (children.length === 1 && paragraphs === 1)) {
    children = children.flatMap((child) => (isParagraph(child) ? (child.slice(2) as ComarkNode[]) : [child]));
  }
  const checked = node.attrs?.checked;
  if (checked !== true && checked !== false) return ["li", {}, ...children];
  const box: ElementNode = ["input", { class: "task-list-item-checkbox", type: "checkbox", ":disabled": "true", ...(checked ? { ":checked": "true" } : {}) }];
  const [first, ...rest] = children;
  const withSpace = (items: ComarkNode[]): ComarkNode[] => {
    const [head, ...tail] = items;
    if (head === undefined) return [box];
    return typeof head === "string" ? [box, ` ${head}`, ...tail] : [box, " ", head, ...tail];
  };
  // The checkbox goes first in the item's text. The allowlist refuses it inside a paragraph, which Markdown would
  // need for a task item with two paragraphs or with a paragraph before a nested block in a loose list.
  if (first !== undefined && isParagraph(first)) {
    report({
      state,
      problem: node.content?.some(hasTableLook)
        ? "a table in a task item can't have widths, colors, borders or dropdowns"
        : "a task item can hold only one paragraph",
    });
    children = [["p", first[1], ...withSpace(first.slice(2) as ComarkNode[])], ...rest];
  } else {
    const inlineEnd = children.findIndex((child) => Array.isArray(child) && !["strong", "em", "del", "code", "a", "br", "img"].includes(String(child[0])));
    const end = inlineEnd === -1 ? children.length : inlineEnd;
    children = [...withSpace(children.slice(0, end)), ...children.slice(end)];
  }
  return ["li", { class: "task-list-item" }, ...children];
}

interface ListOptions {
  node: JSONContent;
  state: State;
}

function list(options: ListOptions): ElementNode {
  const { node, state } = options;
  const items = node.content ?? [];
  // A tight list stays tight only while each item has at most one paragraph.
  const tight = node.attrs?.tight !== false && items.every((item) => (item.content ?? []).filter((child) => child.type === "paragraph").length <= 1);
  const children = items.map((item) => listItem({ node: item, tight, state }));
  const hasTask = items.some((item) => item.attrs?.checked === true || item.attrs?.checked === false);
  if (node.type === "bulletList") return ["ul", hasTask ? { class: "contains-task-list" } : {}, ...children];
  if (hasTask) report({ state, problem: "a numbered list can't hold task items" });
  const start = Number(node.attrs?.start ?? 1);
  return ["ol", start === 1 ? {} : { start: String(start) }, ...children];
}

/** The `::table{...}` props of a table's look. None: the table is written as plain Markdown. */
function tableLook(node: JSONContent) {
  const rows = node.content ?? [];
  const header = rows[0]?.content ?? [];
  const props: Record<string, unknown> = {};
  const widths = header.flatMap((cell) => (typeof cell.attrs?.width === "number" ? [cell.attrs.width] : []));
  if (widths.length > 0 && widths.length === header.length) props.widths = writeTableWidths(widths);
  if (node.attrs?.layout != null) props.layout = node.attrs.layout;
  if (node.attrs?.borders != null) props.borders = node.attrs.borders;
  const fills = rows.flatMap((row, rowIndex) => (row.content ?? []).flatMap((cell, columnIndex) => {
    const color = cell.attrs?.fill as TableColor | null | undefined;
    return color ? [{ row: rowIndex + 1, column: columnIndex + 1, color }] : [];
  }));
  if (fills.length > 0) props.fills = writeTableFills(fills);
  const dropdowns = header.flatMap((cell, columnIndex) => {
    const options = cell.attrs?.options as TableOption[] | null | undefined;
    return options ? [{ column: columnIndex + 1, options }] : [];
  });
  if (dropdowns.length > 0) props.dropdowns = writeTableDropdowns(dropdowns);
  return props;
}

/** The table is written inside `::table{...}`, not as plain Markdown. */
export function hasTableLook(node: JSONContent) {
  return node.type === "table" && Object.keys(tableLook(node)).length > 0;
}

interface TableOptions {
  node: JSONContent;
  state: State;
}

function table(options: TableOptions): ElementNode {
  const { node, state } = options;
  const rows = (node.content ?? []).map((row, rowIndex): ElementNode => {
    const cells = (row.content ?? []).map((cell): ElementNode => {
      if (Number(cell.attrs?.colspan ?? 1) !== 1 || Number(cell.attrs?.rowspan ?? 1) !== 1) report({
        state,
        problem: "merged table cells have no Markdown form",
      });
      // GFM: the first row is the header row.
      const tag = rowIndex === 0 ? "th" : "td";
      const align = cell.attrs?.align;
      const content = (cell.content ?? []).flatMap((child) => {
        if (child.type !== "paragraph") return (report({ state, problem: "a table cell holds more than text" }), []);
        return inline({ content: child.content, state });
      });
      return [tag, typeof align === "string" ? { style: `text-align:${align}` } : {}, ...content];
    });
    return ["tr", {}, ...cells];
  });
  const [head, ...body] = rows;
  const look = tableLook(node);
  if (!head) return ["table", look];
  return body.length > 0 ? ["table", look, ["thead", {}, head], ["tbody", {}, ...body]] : ["table", look, ["thead", {}, head]];
}

function codeBlock(node: JSONContent): ElementNode {
  const language = typeof node.attrs?.language === "string" && node.attrs.language !== "" ? node.attrs.language : undefined;
  const props: Record<string, unknown> = {};
  if (language !== undefined) props.language = language;
  if (node.attrs?.filename != null) props.filename = node.attrs.filename;
  if (Array.isArray(node.attrs?.highlights) && node.attrs.highlights.length > 0) props.highlights = [...node.attrs.highlights];
  const code = (node.content ?? []).map((child) => child.text ?? "").join("");
  return ["pre", props, ["code", language !== undefined ? { class: `language-${language}` } : {}, code]];
}

interface ComponentOptions {
  node: JSONContent;
  state: State;
}

function component(options: ComponentOptions): ElementNode {
  const { node, state } = options;
  const element = COMPONENTS.get(node.type!)!;
  // Catalog order: Comark writes props in the order it gets them.
  const props: Record<string, unknown> = {};
  for (const key of Object.keys(element.props ?? {})) {
    const value = node.attrs?.[key];
    if (value != null) props[key] = value;
  }
  if (element.noChildren) return [element.tag, props];
  if (element.children) return [element.tag, props, ...blocks({ content: node.content, state })];
  return [element.tag, props, ...containerChildren({ content: node.content, state })];
}

interface BlockOptions {
  node: JSONContent;
  state: State;
}

function block(options: BlockOptions): ComarkNode[] {
  const { node, state } = options;
  switch (node.type) {
    case "paragraph": {
      const content = inline({ content: node.content, state });
      return content.length > 0 ? [["p", {}, ...content]] : [];
    }
    case "heading":
      return [[`h${Number(node.attrs?.level ?? 2)}`, {}, ...inline({ content: node.content, state })]];
    case "bulletList":
    case "orderedList":
      return [list({ node, state })];
    case "blockquote":
      return [["blockquote", {}, ...containerChildren({ content: node.content, state })]];
    case "horizontalRule":
      return [["hr", {}]];
    case "table":
      return [table({ node, state })];
    case "codeBlock":
      return [codeBlock(node)];
    case "lockedBlock":
      // Written back exactly as it was read: the editor never changed it.
      return [...((node.attrs?.nodes ?? []) as ComarkNode[])];
  }
  if (node.type && COMPONENTS.has(node.type)) return [component({ node, state })];
  report({ state, problem: `"${node.type}" has no Markdown form` });
  return [];
}

export interface TiptapToComarkOptions {
  /** The editor's document (editor.getJSON()). */
  doc: JSONContent;
}

export interface TiptapToComarkResult {
  /** Comark's tree, for writeDocumentMarkdown. Use it only when `problems` is empty. */
  nodes: ComarkNode[];
  /** What has no Markdown form, each once. Never saved with a problem: the content would be lost. */
  problems: string[];
}

/** Converts a TipTap document of the documentSchema() back to a Comark tree. A save uses documentToMarkdown, which
 * normalizes the document first and checks the written Markdown reads back the same. */
export function tiptapToComark(options: TiptapToComarkOptions): TiptapToComarkResult {
  const { doc } = options;
  const state: State = { problems: new Set() };
  const nodes = blocks({ content: doc.content, state });
  return { nodes, problems: [...state.problems] };
}
