import type { JSONContent } from "@tiptap/core";
import type { Node as ComarkNode } from "comark";
import { DOCUMENT_ELEMENTS } from "#shared/documents/blocks";
import { misfitTableProps, readTableDropdowns, readTableFills, readTableWidths } from "#shared/documents/table-look";
import { componentElements } from "./extensions";

// Comark tree -> TipTap JSON (M17, decision 0051). The visual editor opens a lesson by parsing its stored Markdown with
// the server's parser settings (#shared/documents/markdown) and converting the tree here. Only what the block catalog
// allows has a mapping; anything else is a problem, never dropped: a lesson with any problem doesn't open in the
// visual editor (see open-document.ts). tiptapToComark is the way back.

type ElementNode = [string, Record<string, unknown>, ...ComarkNode[]];
type Mark = NonNullable<JSONContent["marks"]>[number];

interface State {
  problems: Set<string>;
}

const INLINE_MARKS: Readonly<Record<string, string>> = { strong: "bold", em: "italic", del: "strike" };
const INLINE_TAGS = new Set(["strong", "em", "del", "code", "a", "br", "img"]);
const COMPONENTS = new Map(componentElements().map((element) => [element.tag, element]));
const HEADINGS: Readonly<Record<string, number>> = { h1: 2, h2: 2, h3: 3, h4: 4 };

/** Props Comark writes itself, which the editor doesn't keep: they come back from the structure on save. */
const GENERATED_PROPS: Readonly<Record<string, ReadonlySet<string>>> = {
  h1: new Set(["id"]),
  h2: new Set(["id"]),
  h3: new Set(["id"]),
  h4: new Set(["id"]),
  ul: new Set(["class"]),
  li: new Set(["class"]),
};

function isElement(node: ComarkNode | undefined): node is ElementNode {
  return Array.isArray(node) && typeof node[0] === "string";
}

/** An element's children (Comark's `[tag, props, ...children]`). */
function childrenOf(node: ElementNode): ComarkNode[] {
  return node.slice(2) as ComarkNode[];
}

interface ReportOptions {
  state: State;
  problem: string;
}

function report(options: ReportOptions) {
  const { state, problem } = options;
  state.problems.add(problem);
}

interface PropsOptions {
  node: ElementNode;
  state: State;
}

/** The element's props, checked: a prop the catalog doesn't list for it would be lost, so it is a problem. */
function props(options: PropsOptions) {
  const { node, state } = options;
  const [tag, raw] = node;
  const allowed = DOCUMENT_ELEMENTS.get(tag)?.props ?? {};
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (key === "$" || GENERATED_PROPS[tag]?.has(key)) continue;
    if (!Object.hasOwn(allowed, key)) {
      report({ state, problem: `"${tag}" has a "${key}" setting the visual editor can't keep` });
      continue;
    }
    out[key] = value;
  }
  return out;
}

interface TextOptions {
  value: string;
  marks: Mark[];
}

function text(options: TextOptions): JSONContent[] {
  const { value, marks } = options;
  if (value === "") return [];
  return [marks.length > 0 ? { type: "text", text: value, marks: [...marks] } : { type: "text", text: value }];
}

interface InlineOptions {
  nodes: readonly ComarkNode[];
  marks: Mark[];
  state: State;
}

/** Inline content: marks become TipTap marks on the text they wrap. */
function inline(options: InlineOptions): JSONContent[] {
  const { nodes, marks, state } = options;
  const out: JSONContent[] = [];
  for (const node of nodes) {
    if (typeof node === "string") {
      out.push(...text({ value: node, marks }));
      continue;
    }
    if (!isElement(node)) {
      report({ state, problem: "a comment" });
      continue;
    }
    const [tag, , ...children] = node;
    const nodeProps = props({ node, state });
    const mark = INLINE_MARKS[tag];
    if (mark) out.push(...inline({ nodes: children, marks: [...marks, { type: mark }], state }));
    else if (tag === "a") out.push(...inline({
      nodes: children,
      marks: [...marks, { type: "link", attrs: { href: nodeProps.href } }],
      state,
    }));
    else if (tag === "code") {
      if (children.some((child) => typeof child !== "string")) report({
        state,
        problem: "inline code holds more than text",
      });
      out.push(...text({
        value: children.filter((child) => typeof child === "string").join(""),
        marks: [...marks, { type: "code" }],
      }));
    } else if (tag === "br") out.push(withMarks({ node: { type: "hardBreak" }, marks }));
    else if (tag === "img") {
      const attrs: Record<string, unknown> = { src: nodeProps.src, alt: nodeProps.alt ?? null, title: nodeProps.title ?? null, width: nodeProps.width ?? null };
      out.push(withMarks({ node: { type: "image", attrs }, marks }));
    } else report({ state, problem: `"${tag}" can't sit inside text` });
  }
  return out;
}

interface WithMarksOptions {
  node: JSONContent;
  marks: Mark[];
}

function withMarks(options: WithMarksOptions): JSONContent {
  const { node, marks } = options;
  return marks.length > 0 ? { ...node, marks: [...marks] } : node;
}

function paragraph(content: JSONContent[]): JSONContent {
  return content.length > 0 ? { type: "paragraph", content } : { type: "paragraph" };
}

interface BlocksOptions {
  nodes: readonly ComarkNode[];
  state: State;
}

/**
 * Block content. Comark writes a container's text without a paragraph when it is the container's only paragraph
 * (and in tight lists): those inline runs become a paragraph here, and tiptapToComark unwraps them again.
 */
function blocks(options: BlocksOptions): JSONContent[] {
  const { nodes, state } = options;
  const out: JSONContent[] = [];
  let run: ComarkNode[] = [];
  const flush = () => {
    if (run.length > 0) out.push(paragraph(inline({ nodes: run, marks: [], state })));
    run = [];
  };
  for (const node of nodes) {
    if (typeof node === "string" || (isElement(node) && INLINE_TAGS.has(node[0]))) {
      run.push(node);
      continue;
    }
    flush();
    if (!isElement(node)) report({ state, problem: "a comment" });
    else out.push(...block({ node, state }));
  }
  flush();
  return out;
}

interface ContainerOptions {
  nodes: readonly ComarkNode[];
  state: State;
}

function container(options: ContainerOptions): JSONContent[] {
  const { nodes, state } = options;
  const content = blocks({ nodes, state });
  return content.length > 0 ? content : [paragraph([])];
}

interface ListItemOptions {
  node: ElementNode;
  state: State;
}

function listItem(options: ListItemOptions): JSONContent {
  const { node, state } = options;
  const [tag, , ...children] = node;
  if (tag !== "li") {
    report({ state, problem: `"${tag}" inside a list` });
    return { type: "listItem", content: [paragraph([])] };
  }
  props({ node, state });
  // A task item starts with Comark's checkbox, then a space, then the text (inside the first paragraph when wrapped).
  let checked: boolean | null = null;
  const takeCheckbox = (items: readonly ComarkNode[]): ComarkNode[] => {
    const [first, second, ...rest] = items;
    if (!isElement(first) || first[0] !== "input") return [...items];
    checked = first[1][":checked"] === "true";
    if (second === undefined) return [];
    if (typeof second === "string") return second.startsWith(" ") ? [second.slice(1), ...rest] : [second, ...rest];
    return [second, ...rest];
  };
  const [first, ...others] = children;
  const body = isElement(first) && first[0] === "p" ? [["p", first[1], ...takeCheckbox(childrenOf(first))] as ElementNode, ...others] : takeCheckbox(children);
  return { type: "listItem", attrs: { checked }, content: container({ nodes: body, state }) };
}

interface ListOptions {
  node: ElementNode;
  state: State;
}

function list(options: ListOptions): JSONContent {
  const { node, state } = options;
  const [tag, , ...children] = node;
  const items = children.filter((child): child is ElementNode => isElement(child));
  if (items.length !== children.length) report({ state, problem: "loose text inside a list" });
  const nodeProps = props({ node, state });
  const tight = !items.some((item) => childrenOf(item).some((child) => isElement(child) && child[0] === "p"));
  const content = items.map((item) => listItem({ node: item, state }));
  if (tag === "ul") return { type: "bulletList", attrs: { tight }, content };
  const start = nodeProps.start === undefined ? 1 : Number(nodeProps.start);
  return { type: "orderedList", attrs: { start, tight }, content };
}

interface TableRowsOptions {
  section: ElementNode;
  state: State;
}

function tableRows(options: TableRowsOptions): JSONContent[] {
  const { section, state } = options;
  return childrenOf(section).flatMap((row): JSONContent[] => {
    if (!isElement(row) || row[0] !== "tr") {
      report({ state, problem: "a table row that isn't a row" });
      return [];
    }
    const cells = childrenOf(row).flatMap((cell): JSONContent[] => {
      if (!isElement(cell) || (cell[0] !== "th" && cell[0] !== "td")) {
        report({ state, problem: "a table cell that isn't a cell" });
        return [];
      }
      const { style } = props({ node: cell, state });
      const align = typeof style === "string" ? style.replace("text-align:", "") : null;
      return [{ type: cell[0] === "th" ? "tableHeader" : "tableCell", attrs: { align }, content: [paragraph(inline({
        nodes: childrenOf(cell),
        marks: [],
        state,
      }))] }];
    });
    return [{ type: "tableRow", content: cells }];
  });
}

interface TableLookOptions {
  rows: JSONContent[];
  look: Record<string, unknown>;
  state: State;
}

/** Puts the table's widths, colours and dropdowns on its cells, where they move with their row and column. */
function applyTableLook(options: TableLookOptions) {
  const { rows, look, state } = options;
  const misfits = misfitTableProps({ look, cells: rows.map((row) => row.content?.length ?? 0) });
  for (const key of misfits) report({ state, problem: `the table's ${key} don't fit its rows, columns or layout` });
  const set = (target: { row: number; column: number; attrs: Record<string, unknown> }) => {
    const cell = rows[target.row - 1]?.content?.[target.column - 1];
    if (cell) cell.attrs = { ...cell.attrs, ...target.attrs };
  };
  const unread = (name: string) => report({ state, problem: `the table's ${name} can't be read` });
  if (look.widths !== undefined) {
    const widths = readTableWidths(look.widths);
    if (!widths) unread("widths");
    rows.forEach((_, row) => widths?.forEach((width, column) => set({ row: row + 1, column: column + 1, attrs: { width } })));
  }
  if (look.fills !== undefined) {
    const fills = readTableFills(look.fills);
    if (!fills) unread("cell colours");
    fills?.forEach(({ row, column, color }) => set({ row, column, attrs: { fill: color } }));
  }
  if (look.dropdowns !== undefined) {
    const dropdowns = readTableDropdowns(look.dropdowns);
    if (!dropdowns) unread("dropdowns");
    dropdowns?.forEach((dropdown) => set({ row: 1, column: dropdown.column, attrs: { options: dropdown.options } }));
  }
}

interface TableOptions {
  node: ElementNode;
  state: State;
}

function table(options: TableOptions): JSONContent {
  const { node, state } = options;
  const sections = node.slice(2) as ComarkNode[];
  const [head, body, ...rest] = sections;
  if (!isElement(head) || head[0] !== "thead" || head.slice(2).length !== 1 || rest.length > 0 || (body !== undefined && (!isElement(body) || body[0] !== "tbody"))) {
    report({ state, problem: "a table without exactly one header row" });
  }
  const rows = sections.flatMap((section) => (isElement(section) ? tableRows({ section, state }) : []));
  const look = props({ node, state });
  applyTableLook({ rows, look, state });
  return { type: "table", attrs: { layout: look.layout ?? null, borders: look.borders ?? null }, content: rows };
}

interface CodeBlockOptions {
  node: ElementNode;
  state: State;
}

function codeBlock(options: CodeBlockOptions): JSONContent {
  const { node, state } = options;
  const [, , code, ...rest] = node;
  const nodeProps = props({ node, state });
  const language = typeof nodeProps.language === "string" ? nodeProps.language : null;
  if (!isElement(code) || code[0] !== "code" || rest.length > 0) {
    report({ state, problem: "a code block in an unknown shape" });
    return { type: "codeBlock", attrs: { language } };
  }
  const [, codeProps, ...codeChildren] = code;
  for (const [key, value] of Object.entries(codeProps)) {
    if (key !== "$" && !(key === "class" && value === `language-${language}`)) report({
      state,
      problem: `code has a "${key}" setting the visual editor can't keep`,
    });
  }
  if (codeChildren.some((child) => typeof child !== "string")) report({
    state,
    problem: "a code block holds more than text",
  });
  const value = codeChildren.filter((child) => typeof child === "string").join("");
  const attrs = { language, filename: nodeProps.filename ?? null, highlights: nodeProps.highlights ?? null };
  return value === "" ? { type: "codeBlock", attrs } : { type: "codeBlock", attrs, content: [{ type: "text", text: value }] };
}

interface ComponentOptions {
  node: ElementNode;
  state: State;
}

function component(options: ComponentOptions): JSONContent {
  const { node, state } = options;
  const [tag, , ...children] = node;
  const element = COMPONENTS.get(tag)!;
  const nodeProps = props({ node, state });
  const attrs = Object.fromEntries(Object.keys(element.props ?? {}).map((key) => [key, nodeProps[key] ?? null]));
  if (element.noChildren) {
    if (children.length > 0) report({ state, problem: `"${tag}" holds content` });
    return { type: element.node, attrs };
  }
  if (element.children) {
    // Tabs and code groups hold only their own items; Comark may leave blank text between them.
    const items = children.filter((child) => !(typeof child === "string" && child.trim() === ""));
    const content = items.flatMap((child) => (isElement(child) && element.children!.includes(child[0]) ? block({
      node: child,
      state,
    }) : (report({
      state,
      problem: `"${tag}" holds something else than its items`,
    }), [])));
    return content.length > 0 ? { type: element.node, attrs, content } : { type: element.node, attrs };
  }
  return { type: element.node, attrs, content: container({ nodes: children, state }) };
}

interface BlockOptions {
  node: ElementNode;
  state: State;
}

function block(options: BlockOptions): JSONContent[] {
  const { node, state } = options;
  const [tag, , ...children] = node;
  const level = HEADINGS[tag];
  if (level !== undefined) {
    props({ node, state });
    const content = inline({ nodes: children, marks: [], state });
    return [content.length > 0 ? { type: "heading", attrs: { level }, content } : { type: "heading", attrs: { level } }];
  }
  switch (tag) {
    case "p":
      props({ node, state });
      return [paragraph(inline({ nodes: children, marks: [], state }))];
    case "ul":
    case "ol":
      return [list({ node, state })];
    case "blockquote":
      props({ node, state });
      return [{ type: "blockquote", content: container({ nodes: children, state }) }];
    case "hr":
      props({ node, state });
      return [{ type: "horizontalRule" }];
    case "table":
      return [table({ node, state })];
    case "pre":
      return [codeBlock({ node, state })];
  }
  if (COMPONENTS.has(tag)) return [component({ node, state })];
  report({
    state,
    problem: DOCUMENT_ELEMENTS.has(tag) ? `"${tag}" in a place the visual editor doesn't know` : `"${tag}" has no visual form`,
  });
  return [];
}

export interface ComarkToTiptapOptions {
  /** The parsed document's top-level nodes (Comark's tree). */
  nodes: readonly ComarkNode[];
  /** Top-level nodes (by index) to keep as locked blocks, with the reason each can't be edited. */
  locked?: ReadonlyMap<number, string>;
}

interface LockedBlockOptions {
  nodes: readonly ComarkNode[];
  reason: string;
}

/** A locked block holding `nodes` exactly (see extensions.ts). */
export function lockedBlock(options: LockedBlockOptions): JSONContent {
  const { nodes, reason } = options;
  return { type: "lockedBlock", attrs: { nodes: [...nodes], reason } };
}

export interface ComarkToTiptapResult {
  /** The TipTap document. Use it only when `problems` is empty. */
  content: JSONContent;
  /** What the editor can't hold, each once. Any problem means the document must not open in the visual editor. */
  problems: string[];
}

/** Converts a Comark tree to a TipTap document of the documentSchema(). */
export function comarkToTiptap(options: ComarkToTiptapOptions): ComarkToTiptapResult {
  const { nodes, locked } = options;
  const state: State = { problems: new Set() };
  const content = locked && locked.size > 0
    ? nodes.flatMap((node, index) => {
      const reason = locked.get(index);
      return reason === undefined ? blocks({ nodes: [node], state }) : [lockedBlock({ nodes: [node], reason })];
    })
    : blocks({ nodes, state });
  return { content: { type: "doc", content: content.length > 0 ? content : [paragraph([])] }, problems: [...state.problems] };
}
