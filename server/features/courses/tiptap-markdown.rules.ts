import type { ElementNode, Node as ComarkNode } from "comark";
import { renderMarkdown } from "comark/render";
import { isAllowedLinkHref } from "#shared/documents";

// The one-off converter for M15's migration: a document saved as editor JSON (TipTap, decision 0017) becomes
// Markdown. The old allowlist limited the JSON to 13 node types (doc, paragraph, heading 1 to 4, bulletList,
// orderedList, listItem, blockquote, codeBlock, horizontalRule, image, hardBreak, text) and 6 marks (bold, italic,
// underline, strike, code, link), so no library is needed. Nodes become a Comark tree and Comark's own serializer
// writes the Markdown, so escaping lives in one place. Underline has no Markdown form: it is dropped and its text kept
// (owner, Dec 16). documentJsonProblems lists what the conversion would lose without a trace (a node or mark outside
// that list, a link the Markdown parser would turn into plain text), and the result is then checked like a save
// (server/db/m15-values.ts), so anything the new allowlist refuses (an image without alt text, a code language not on
// the list) stops the migration instead of changing quietly. Pure and tested without a database.

interface TiptapMark {
  type: string;
  attrs?: Record<string, unknown>;
}

interface TiptapNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: TiptapNode[];
  marks?: TiptapMark[];
  text?: string;
}

/** Outer to inner: a link holds bold, bold holds italic, ..., and code is innermost. */
const MARK_ORDER = ["link", "bold", "italic", "strike", "code"] as const;
type MarkName = (typeof MARK_ORDER)[number];
const MARK_TAGS: Record<MarkName, string> = { link: "a", bold: "strong", italic: "em", strike: "del", code: "code" };
const EMPHASIS: ReadonlySet<MarkName> = new Set(["bold", "italic", "strike"]);

/** One piece of inline content: text with its marks, or a hard break. */
interface InlineItem {
  text: string | null;
  marks: Map<MarkName, string>;
}

function isMarkName(type: string): type is MarkName {
  return (MARK_ORDER as readonly string[]).includes(type);
}

function inlineItems(nodes: readonly TiptapNode[]): InlineItem[] {
  const items: InlineItem[] = [];
  for (const node of nodes) {
    if (node.type === "hardBreak") {
      items.push({ text: null, marks: new Map() });
      continue;
    }
    if (node.type !== "text" || !node.text) continue;
    const marks = new Map<MarkName, string>();
    for (const mark of node.marks ?? []) {
      if (!isMarkName(mark.type)) continue; // underline: dropped, text kept.
      marks.set(mark.type, mark.type === "link" ? String(mark.attrs?.href ?? "") : "");
    }
    items.push(...splitEdgeSpaces({ text: node.text, marks }));
  }
  return items;
}

/**
 * Markdown can't open emphasis before a space (`** bold**` is plain text), so spaces at the edge of bold, italic or
 * strike text move outside the mark. Code keeps its spaces.
 */
function splitEdgeSpaces(item: InlineItem): InlineItem[] {
  const text = item.text ?? "";
  if (item.marks.has("code") || ![...item.marks.keys()].some((mark) => EMPHASIS.has(mark))) return [item];
  const plainMarks = new Map([...item.marks].filter(([mark]) => !EMPHASIS.has(mark)));
  const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(text)!;
  const [, before = "", middle = "", after = ""] = match;
  const out: InlineItem[] = [];
  if (before) out.push({ text: before, marks: plainMarks });
  if (middle) out.push({ text: middle, marks: item.marks });
  if (after) out.push({ text: after, marks: plainMarks });
  return out;
}

interface BuildInlineOptions {
  items: readonly InlineItem[];
  level: number;
}

/** Groups neighbours that share the next mark, so `**a** **b**` across two text nodes stays one bold run. */
function buildInline(options: BuildInlineOptions): ComarkNode[] {
  const { items, level } = options;
  if (level === MARK_ORDER.length) {
    return items.map((item): ComarkNode => (item.text === null ? ["br", {}] : item.text));
  }
  const mark = MARK_ORDER[level]!;
  const out: ComarkNode[] = [];
  let index = 0;
  while (index < items.length) {
    const value = items[index]!.marks.get(mark);
    let end = index + 1;
    while (end < items.length && items[end]!.marks.get(mark) === value) end += 1;
    const inner = buildInline({ items: items.slice(index, end), level: level + 1 });
    if (value === undefined) out.push(...inner);
    else out.push([MARK_TAGS[mark], mark === "link" ? { href: value } : {}, ...inner] as ElementNode);
    index = end;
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

function text(node: TiptapNode) {
  return (node.content ?? []).map((child) => child.text ?? "").join("");
}

/** A list item or quote with a single paragraph holds its text directly, as Comark's parser gives it. */
function blockChildren(nodes: readonly TiptapNode[]): ComarkNode[] {
  const blocks = nodes.flatMap(convertBlock);
  const [only] = blocks;
  if (blocks.length === 1 && Array.isArray(only) && only[0] === "p") return only.slice(2) as ComarkNode[];
  return blocks;
}

function convertBlock(node: TiptapNode): ComarkNode[] {
  const content = node.content ?? [];
  switch (node.type) {
    case "paragraph": {
      const inline = buildInline({ items: inlineItems(content), level: 0 });
      return inline.length > 0 ? [["p", {}, ...inline]] : [];
    }
    case "heading": {
      const level = Math.min(Math.max(Number(node.attrs?.level) || 2, 1), 4);
      const inline = buildInline({ items: inlineItems(content), level: 0 });
      return inline.length > 0 ? [[`h${level}`, {}, ...inline]] : [];
    }
    case "bulletList":
      return [["ul", {}, ...content.map((item) => ["li", {}, ...blockChildren(item.content ?? [])] as ElementNode)]];
    case "orderedList": {
      const start = Number(node.attrs?.start);
      const props = Number.isSafeInteger(start) && start > 1 ? { start: String(start) } : {};
      return [["ol", props, ...content.map((item) => ["li", {}, ...blockChildren(item.content ?? [])] as ElementNode)]];
    }
    case "blockquote":
      return [["blockquote", {}, ...blockChildren(content)]];
    case "codeBlock": {
      const language = typeof node.attrs?.language === "string" && node.attrs.language ? node.attrs.language : undefined;
      return [["pre", language ? { language } : {}, ["code", language ? { class: `language-${language}` } : {}, text(node)]]];
    }
    case "horizontalRule":
      return [["hr", {}]];
    case "image": {
      const props: Record<string, unknown> = { src: node.attrs?.src, alt: node.attrs?.alt ?? "" };
      if (typeof node.attrs?.title === "string" && node.attrs.title) props.title = node.attrs.title;
      return [["p", {}, ["img", props]]];
    }
    default:
      return [];
  }
}

const KNOWN_NODES: ReadonlySet<string> = new Set([
  "doc", "paragraph", "heading", "bulletList", "orderedList", "listItem", "blockquote", "codeBlock", "horizontalRule",
  "image", "hardBreak", "text",
]);
const INLINE_NODES: ReadonlySet<string> = new Set(["text", "hardBreak"]);
const INLINE_PARENTS: ReadonlySet<string> = new Set(["paragraph", "heading", "codeBlock"]);

interface CollectProblemsOptions {
  node: TiptapNode;
  parent: string;
  problems: Set<string>;
}

function collectProblems(options: CollectProblemsOptions) {
  const { node, parent, problems } = options;
  if (!KNOWN_NODES.has(node.type)) problems.add(`node "${node.type}" has no Markdown form`);
  else if (INLINE_NODES.has(node.type) !== INLINE_PARENTS.has(parent)) problems.add(`node "${node.type}" inside "${parent}" is skipped`);
  for (const mark of node.marks ?? []) {
    if (mark.type === "underline") continue;
    if (!isMarkName(mark.type)) problems.add(`mark "${mark.type}" has no Markdown form`);
    else if (mark.type === "link" && !isAllowedLinkHref(String(mark.attrs?.href ?? ""))) problems.add(`link "${String(mark.attrs?.href ?? "")}" is not allowed`);
  }
  for (const child of node.content ?? []) collectProblems({ node: child, parent: node.type, problems });
}

/**
 * What the conversion would drop or change without the Markdown check seeing it, each once. Empty for anything the
 * old allowlist (decision 0017) saved, except a link the new rules don't allow.
 */
export function documentJsonProblems(document: unknown) {
  const root = document as TiptapNode | null;
  if (!root || root.type !== "doc") return root === null ? [] : ["the body is not an editor document"];
  const problems = new Set<string>();
  for (const child of root.content ?? []) collectProblems({ node: child, parent: "doc", problems });
  return [...problems];
}

/** Markdown for a stored editor-JSON document ("" for an empty one). Not yet checked: see the file comment. */
export async function documentJsonToMarkdown(document: unknown): Promise<string> {
  const root = document as TiptapNode | null;
  if (!root || root.type !== "doc") return "";
  const nodes = (root.content ?? []).flatMap(convertBlock);
  if (nodes.length === 0) return "";
  return `${(await renderMarkdown({ nodes })).trimEnd()}\n`;
}
