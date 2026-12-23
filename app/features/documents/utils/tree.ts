import { isAllowedLinkHref } from "#shared/documents";
import type { DocumentTree, DocumentTreeNode } from "#shared/documents";
import { DOCUMENT_COMPONENTS } from "./prose-components";
import { styledTable } from "./table-tree";

// The server builds the render tree from an allowlist, so a stored tree holds only these tags. The page still checks:
// a tree that was changed in storage, or an older one, must not be able to put a `script`, `iframe` or `style` on the
// page, a `javascript:` link, or a style that covers the page. Text stays text, and so does everything else here:
// nothing renders HTML.

/** The tags drawn by a component of ours, plus the three Vue draws as plain elements (`del`, `br`, the code line `span`). */
const ALLOWED_TAGS = new Set([...Object.keys(DOCUMENT_COMPONENTS), "del", "br", "span"]);

/** A highlighted code token's style: only Shiki's colour and font variables (`--shiki-light:#24292e;--shiki-dark:#e1e4e8`). */
const SHIKI_DECLARATION = /^--shiki-[a-z]+(?:-[a-z]+)*:(?:#[0-9a-f]{3,8}|italic|bold|normal|underline|none)$/i;

/** Table cells: the alignment the server writes, nothing else. */
const CELL_STYLES = new Set(["text-align:left", "text-align:center", "text-align:right"]);

function isShikiStyle(value: unknown) {
  if (typeof value !== "string" || value.length === 0 || value.length > 500) return false;
  return value.split(";").every((declaration) => SHIKI_DECLARATION.test(declaration.trim()));
}

interface IsAllowedStyleOptions {
  tag: string;
  value: unknown;
}

function isAllowedStyle(options: IsAllowedStyleOptions) {
  const { tag, value } = options;
  if (tag === "span") return isShikiStyle(value);
  if (tag === "th" || tag === "td") return CELL_STYLES.has(value as string);
  return false;
}

interface SafePropsOptions {
  tag: string;
  props: Record<string, unknown> | undefined;
}

/**
 * Props the page never passes on, whatever the tree says: event handlers, raw HTML, `as` (it would swap the element a
 * component draws) and `:name` bindings (Comark reads their value as data), and a style that isn't one the server writes.
 */
function safeProps(options: SafePropsOptions) {
  const { tag, props } = options;
  return Object.fromEntries(
    Object.entries(props ?? {}).filter(([key, value]) => {
      if (/^on/i.test(key) || key === "innerHTML" || key === "srcdoc" || key === "as" || key.startsWith(":")) return false;
      if (key === "style") return isAllowedStyle({ tag, value });
      return true;
    }),
  );
}

function cleanNode(node: DocumentTreeNode): DocumentTreeNode | null {
  if (typeof node === "string") return node;
  if (!Array.isArray(node)) return null;
  const [tag, props, ...children] = node;
  if (typeof tag !== "string" || !ALLOWED_TAGS.has(tag)) return null;
  const safeChildren = children.map(cleanNode).filter((child): child is DocumentTreeNode => child !== null);
  // A link the save rule would refuse (javascript:, data:, another site path) keeps its text, not its link.
  if (tag === "a" && !isAllowedLinkHref(props?.href)) return ["span", {}, ...safeChildren];
  const safe: DocumentTreeNode = [tag, safeProps({ tag, props }), ...safeChildren];
  return tag === "table" ? styledTable(safe) : safe;
}

/** The tree with every element the page doesn't draw left out (with its children), and unsafe props dropped. */
export function safeTree(tree: DocumentTree): DocumentTree {
  return { format: tree.format, nodes: tree.nodes.map(cleanNode).filter((node): node is DocumentTreeNode => node !== null) };
}
