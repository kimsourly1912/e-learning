import type { DocumentTree, DocumentTreeNode } from "#shared/documents";
import { safeTree } from "./tree";

// The "On this page" list: a lesson's h2 and h3 with the ids the server gave them, read from the same safe tree the page
// draws, so every entry points at a heading that is on the page.

export interface LessonHeading {
  id: string;
  level: 2 | 3;
  text: string;
}

/** Their content isn't all on the page (a closed tab or section), so a link into them could lead nowhere. */
const HIDDEN_CONTENT = new Set(["tabs", "code-group", "collapsible"]);

function textOf(node: DocumentTreeNode): string {
  if (typeof node === "string") return node;
  return (node.slice(2) as DocumentTreeNode[]).map(textOf).join("");
}

function headingsIn(node: DocumentTreeNode): LessonHeading[] {
  if (typeof node === "string") return [];
  const [tag, props] = node;
  if (HIDDEN_CONTENT.has(tag)) return [];
  if (tag === "h2" || tag === "h3") {
    const id = props?.id;
    const text = textOf(node).trim();
    return typeof id === "string" && id !== "" && text !== "" ? [{ id, level: tag === "h2" ? 2 : 3, text }] : [];
  }
  return (node.slice(2) as DocumentTreeNode[]).flatMap(headingsIn);
}

export function lessonHeadings(tree: DocumentTree): LessonHeading[] {
  return safeTree(tree).nodes.flatMap(headingsIn);
}
