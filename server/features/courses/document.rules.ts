import { documentTooLargeError } from "./courses.errors";
import { FILE_FOLDERS } from "./files.rules";

// Document lessons are editor JSON (TipTap / ProseMirror: nodes with type, attrs, content, marks, text).
// Before saving, the server rebuilds the document from an allowlist (decision 0017): unknown nodes are dropped
// with everything inside them, unknown marks and attributes are dropped, links keep only http(s) and mailto
// addresses, and images keep only this lesson's own uploaded files. Nothing a browser could run survives, so the
// learner page (M8) can render it with escaping alone. Pure and tested without a database.

/** One node of a sanitized document. */
export interface DocNode {
  type: string;
  attrs?: Record<string, string | number | null>;
  content?: DocNode[];
  marks?: DocMark[];
  text?: string;
}

export interface DocMark {
  type: string;
  attrs?: Record<string, string>;
}

/** Limits that keep one save cheap to check and to render. */
export const DOCUMENT_LIMITS = { maxJsonLength: 500_000, maxDepth: 24, maxNodes: 20_000 } as const;

export const EMPTY_DOCUMENT: DocNode = { type: "doc", content: [{ type: "paragraph" }] };

type ChildKind = "block" | "inline" | "listItem" | "plainText" | "none";

interface NodeRule {
  /** What the node may contain. */
  children: ChildKind;
  /** Whether the node itself is a block or inline node. */
  kind: "block" | "inline" | "listItem";
  attrs?: (raw: Record<string, unknown>, context: SanitizeContext) => DocNode["attrs"] | "drop";
}

interface SanitizeContext {
  lessonId: string;
  nodes: number;
}

const HEADING_LEVELS = new Set([1, 2, 3, 4]);
const LANGUAGE_PATTERN = /^[a-z0-9+#-]{1,20}$/i;
const IMAGE_FILE_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg|webp)$/;

function shortText(value: unknown, max: number) {
  return typeof value === "string" ? value.slice(0, max) : null;
}

/** An image may only show a file uploaded for this lesson: /files/lesson-images/<lessonId>/<uuid>.<ext>. */
function isOwnLessonImage(src: unknown, lessonId: string) {
  if (typeof src !== "string") return false;
  const prefix = `/files/${FILE_FOLDERS.lessonImage}/${lessonId}/`;
  return src.startsWith(prefix) && IMAGE_FILE_PATTERN.test(src.slice(prefix.length));
}

const NODE_RULES: Record<string, NodeRule> = {
  paragraph: { children: "inline", kind: "block" },
  heading: {
    children: "inline",
    kind: "block",
    attrs: (raw) => ({ level: HEADING_LEVELS.has(raw.level as number) ? (raw.level as number) : 2 }),
  },
  bulletList: { children: "listItem", kind: "block" },
  orderedList: {
    children: "listItem",
    kind: "block",
    attrs: (raw) => {
      const start = raw.start;
      return { start: Number.isSafeInteger(start) && (start as number) >= 1 ? (start as number) : 1 };
    },
  },
  listItem: { children: "block", kind: "listItem" },
  blockquote: { children: "block", kind: "block" },
  codeBlock: {
    children: "plainText",
    kind: "block",
    attrs: (raw) => ({ language: typeof raw.language === "string" && LANGUAGE_PATTERN.test(raw.language) ? raw.language : null }),
  },
  horizontalRule: { children: "none", kind: "block" },
  image: {
    children: "none",
    kind: "block",
    attrs: (raw, context) => {
      if (!isOwnLessonImage(raw.src, context.lessonId)) return "drop";
      return { src: raw.src as string, alt: shortText(raw.alt, 300), title: shortText(raw.title, 300) };
    },
  },
  hardBreak: { children: "none", kind: "inline" },
};

const SIMPLE_MARKS = new Set(["bold", "italic", "underline", "strike", "code"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Only absolute http(s) and mailto links. Everything else (javascript:, data:, relative tricks) is dropped. */
export function safeLinkHref(value: unknown): string | null {
  if (typeof value !== "string" || value.length > 2000) return null;
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  return url.protocol === "https:" || url.protocol === "http:" || url.protocol === "mailto:" ? url.href : null;
}

function sanitizeMarks(raw: unknown): DocMark[] {
  if (!Array.isArray(raw)) return [];
  const marks: DocMark[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!isRecord(item) || typeof item.type !== "string" || seen.has(item.type)) continue;
    if (SIMPLE_MARKS.has(item.type)) {
      marks.push({ type: item.type });
      seen.add(item.type);
    } else if (item.type === "link") {
      const href = safeLinkHref(isRecord(item.attrs) ? item.attrs.href : undefined);
      if (href) {
        marks.push({ type: "link", attrs: { href } });
        seen.add("link");
      }
    }
  }
  return marks;
}

function countNode(context: SanitizeContext) {
  context.nodes += 1;
  if (context.nodes > DOCUMENT_LIMITS.maxNodes) throw documentTooLargeError();
}

function sanitizeText(raw: Record<string, unknown>, withMarks: boolean): DocNode | null {
  if (typeof raw.text !== "string" || raw.text.length === 0) return null;
  const marks = withMarks ? sanitizeMarks(raw.marks) : [];
  return marks.length > 0 ? { type: "text", text: raw.text, marks } : { type: "text", text: raw.text };
}

function sanitizeChildren(raw: unknown, allowed: ChildKind, depth: number, context: SanitizeContext): DocNode[] {
  if (allowed === "none" || !Array.isArray(raw)) return [];
  if (depth > DOCUMENT_LIMITS.maxDepth) throw documentTooLargeError();
  const children: DocNode[] = [];
  for (const item of raw) {
    if (!isRecord(item) || typeof item.type !== "string") continue;
    countNode(context);
    if (item.type === "text") {
      if (allowed !== "inline" && allowed !== "plainText") continue;
      const text = sanitizeText(item, allowed === "inline");
      if (text) children.push(text);
      continue;
    }
    const rule = Object.hasOwn(NODE_RULES, item.type) ? NODE_RULES[item.type] : undefined;
    if (!rule || allowed === "plainText") continue; // Unknown node: dropped with everything inside it.
    const fits = (allowed === "block" && rule.kind === "block")
      || (allowed === "inline" && rule.kind === "inline")
      || (allowed === "listItem" && rule.kind === "listItem");
    if (!fits) continue;

    const attrs = rule.attrs ? rule.attrs(isRecord(item.attrs) ? item.attrs : {}, context) : undefined;
    if (attrs === "drop") continue;
    const node: DocNode = { type: item.type };
    if (attrs) node.attrs = attrs;
    if (rule.children !== "none") {
      const content = sanitizeChildren(item.content, rule.children, depth + 1, context);
      // Lists need items and list items need a block; empty ones are dropped rather than saved broken.
      if (rule.children === "listItem" && content.length === 0) continue;
      if (rule.kind === "listItem" && content.length === 0) content.push({ type: "paragraph" });
      if (rule.children === "block" && rule.kind === "block" && content.length === 0) content.push({ type: "paragraph" });
      if (content.length > 0) node.content = content;
    }
    children.push(node);
  }
  return children;
}

export interface SanitizeDocumentOptions {
  /** The editor JSON as the client sent it. */
  input: unknown;
  /** Images may only point at this lesson's uploads. */
  lessonId: string;
}

/**
 * Rebuilds a document from the allowlist. Anything that isn't a "doc" node becomes an empty document; a
 * document with no blocks left gets one empty paragraph. Throws 400 DOCUMENT_TOO_LARGE past the limits.
 */
export function sanitizeDocument(options: SanitizeDocumentOptions): DocNode {
  const { input, lessonId } = options;
  if (JSON.stringify(input ?? null).length > DOCUMENT_LIMITS.maxJsonLength) throw documentTooLargeError();
  if (!isRecord(input) || input.type !== "doc") return structuredClone(EMPTY_DOCUMENT);
  const content = sanitizeChildren(input.content, "block", 1, { lessonId, nodes: 0 });
  return { type: "doc", content: content.length > 0 ? content : [{ type: "paragraph" }] };
}

/** The R2 keys of every image a document shows (for deleting them with the lesson). */
export function documentImageKeys(document: DocNode | null): string[] {
  if (!document) return [];
  const keys: string[] = [];
  const visit = (node: DocNode) => {
    const src = node.attrs?.src;
    if (node.type === "image" && typeof src === "string" && src.startsWith("/files/")) keys.push(src.slice("/files/".length));
    node.content?.forEach(visit);
  };
  visit(document);
  return keys;
}

/** Image keys in a document body as stored (null for lessons that aren't documents). */
export function storedDocumentImageKeys(documentBody: string | null) {
  if (documentBody === null) return [];
  return documentImageKeys(JSON.parse(documentBody) as DocNode);
}
