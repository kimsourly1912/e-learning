import type { DocumentTree, DocumentTreeNode } from "#shared/documents";
import { DOCUMENT_COMPONENTS } from "./prose-components";

// The server builds the render tree from an allowlist, so a stored tree holds only these tags. The page still checks:
// a tree that was changed in storage, or an older one, must not be able to put a `script`, `iframe` or `style` on the
// page. Text stays text, and so does everything else here: nothing renders HTML.

/** The tags drawn by a component of ours, plus the three Vue draws as plain elements (`del`, `br`, the code line `span`). */
const ALLOWED_TAGS = new Set([...Object.keys(DOCUMENT_COMPONENTS), "del", "br", "span"]);

function cleanNode(node: DocumentTreeNode): DocumentTreeNode | null {
  if (typeof node === "string") return node;
  if (!Array.isArray(node)) return null;
  const [tag, props, ...children] = node;
  if (typeof tag !== "string" || !ALLOWED_TAGS.has(tag)) return null;
  // No event handler or raw-HTML props, whatever the tree says.
  const safeProps = Object.fromEntries(Object.entries(props ?? {}).filter(([key]) => !/^on/i.test(key) && key !== "innerHTML" && key !== "srcdoc"));
  const safeChildren = children.map(cleanNode).filter((child): child is DocumentTreeNode => child !== null);
  return [tag, safeProps, ...safeChildren];
}

/** The tree with every element the page doesn't draw left out (with its children). */
export function safeTree(tree: DocumentTree): DocumentTree {
  return { format: tree.format, nodes: tree.nodes.map(cleanNode).filter((node): node is DocumentTreeNode => node !== null) };
}
