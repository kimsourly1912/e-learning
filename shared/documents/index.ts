import * as v from "valibot";

// Document lessons (M15, decision 0046): the author writes Markdown (Comark syntax: Markdown plus `::component`
// blocks). The server checks every save against an allowlist and refuses anything else, listing every problem; the
// browser only renders the tree the server built. These are the values and shapes both sides need.

/** Longest document body, in characters (the table CHECK is the final guard). */
export const DOCUMENT_MAX_LENGTH = 100_000;
export const LESSON_DESCRIPTION_MAX = 160;

/**
 * Code block languages. Each has a highlighter grammar except `text` (shown plain) and `mermaid` (a diagram, drawn in
 * the browser). A fence with no language shows as plain text too. Any other language is refused.
 */
export const CODE_LANGUAGES = [
  "ts", "typescript", "js", "javascript", "vue", "html", "css", "json", "bash", "sh", "shell",
  "sql", "yaml", "yml", "diff", "md", "markdown", "text", "mermaid",
] as const;
export type CodeLanguage = (typeof CODE_LANGUAGES)[number];

/** Each language's highlighter grammar, for the server's saved lessons and the editor's colours alike. */
const CODE_GRAMMARS = {
  ts: "typescript",
  typescript: "typescript",
  js: "javascript",
  javascript: "javascript",
  vue: "vue",
  html: "html",
  css: "css",
  json: "json",
  bash: "shellscript",
  sh: "shellscript",
  shell: "shellscript",
  sql: "sql",
  yaml: "yaml",
  yml: "yaml",
  diff: "diff",
  md: "markdown",
  markdown: "markdown",
} as const satisfies Record<Exclude<CodeLanguage, "text" | "mermaid">, string>;
export type CodeGrammar = (typeof CODE_GRAMMARS)[keyof typeof CODE_GRAMMARS];

/** The grammar that colours a language; none for `text`, `mermaid`, no language or one not on the list. */
export function codeGrammar(language: unknown): CodeGrammar | undefined {
  return typeof language === "string" && Object.hasOwn(CODE_GRAMMARS, language) ? CODE_GRAMMARS[language as keyof typeof CODE_GRAMMARS] : undefined;
}

/** The highlighter's themes: every token carries both colours, and the page picks one (main.css, `.shiki-code`). */
export const CODE_THEMES = { light: "github-light", dark: "github-dark" } as const;

/** The image description the editor's Insert image writes for the author to replace. A save with it is refused. */
export const IMAGE_ALT_PLACEHOLDER = "Describe the image";

/** An image's optional width: a whole percentage of the text's width (decision 0063). */
export const IMAGE_WIDTH_MIN = 20;
export const IMAGE_WIDTH_MAX = 100;
export const IMAGE_WIDTH_PATTERN = /^(?:[2-9][0-9]|100)$/;

/** Why a save or preview was refused. `element` is the tag or component, `detail` the attribute, value or language. */
export const DOCUMENT_PROBLEM_CODES = [
  /** A tag or component not on the allowlist (`::chart`), or one in a place it can't be (`tabs-item` outside tabs). */
  "ELEMENT_NOT_ALLOWED",
  /** `#####` or `######`: headings go from `##` to `####` (`#` is turned into `##`). */
  "HEADING_LEVEL_NOT_ALLOWED",
  /** An attribute the element doesn't take (`class`, `style`, `id`, `:binding`, ...). */
  "ATTRIBUTE_NOT_ALLOWED",
  /** An allowed attribute with a wrong value (a tab label over 40 characters, a wrong video id, ...). */
  "ATTRIBUTE_INVALID",
  /** A required attribute is missing (a tab's label, a video's provider or id). */
  "ATTRIBUTE_MISSING",
  /** Only https, http, mailto, site paths starting /courses/ and #slug anchors. */
  "LINK_NOT_ALLOWED",
  /** Images may only show this lesson's own uploads. */
  "IMAGE_NOT_ALLOWED",
  /** A relative image path (`images/a.png`, from a lesson file): upload the image in the editor instead (M18). */
  "IMAGE_NOT_UPLOADED",
  "IMAGE_ALT_MISSING",
  /** The image description is still the editor's placeholder (IMAGE_ALT_PLACEHOLDER). */
  "IMAGE_ALT_PLACEHOLDER",
  "CODE_LANGUAGE_NOT_ALLOWED",
  /** The body starts with a lesson file's front matter (`---`, `format: ...`, `---`): split the file first (M18). */
  "FRONT_MATTER_IN_BODY",
] as const;
export type DocumentProblemCode = (typeof DOCUMENT_PROBLEM_CODES)[number];

export const documentProblemSchema = v.object({
  code: v.picklist(DOCUMENT_PROBLEM_CODES),
  element: v.string(),
  detail: v.optional(v.string()),
});
export type DocumentProblem = v.InferOutput<typeof documentProblemSchema>;

/**
 * One node of the render tree: text, or `[tag, props, ...children]` (Comark's shape). Tags and props are only those
 * the allowlist keeps, rebuilt by the server:
 * - Markdown: h2 to h4, p, strong, em, del, code, a {href} (a link title is refused on save), br, ul, ol {start?}, li, input {type: "checkbox",
 *   disabled: true, checked: boolean} (first child of a task list item), blockquote, hr, table, thead, tbody, tr,
 *   th and td {style?: "text-align:left|center|right"}, img {src, alt, title?, width?: "20" to "100"}.
 * - pre {language?, filename?, highlights?: number[], code: string} with one `code` child. Its children are line
 *   spans `["span", {class: "line"} or {class: "line highlight"}, ...tokens]` joined by "\n" text, each token a
 *   `["span", {style: "--shiki-light:#..;--shiki-dark:#.."}, text]` or plain text. A `mermaid` block holds the
 *   diagram source as plain text and is drawn in the browser.
 * - Components: note, tip, warning, caution, tabs > tabs-item {label}, code-group > pre, steps {level?: "2"|"3"|"4"},
 *   prompt {description?}, collapsible {name?}, video-embed {provider: "youtube"|"vimeo", id, title?}. `id` here is
 *   the video id, a prop of the video component, never an HTML id.
 */
export type DocumentTreeNode = string | DocumentTreeElement;
export type DocumentTreeElement = [string, Record<string, unknown>, ...DocumentTreeNode[]];

/** The render tree. `format` goes up when the shape changes; stored trees of an older format are rebuilt. */
export interface DocumentTree {
  format: number;
  nodes: DocumentTreeNode[];
}

/** A light shape check only: the tree is built by the server, never sent by a client. */
export const documentTreeSchema = v.custom<DocumentTree>(
  (value) => typeof value === "object" && value !== null && Array.isArray((value as { nodes?: unknown }).nodes),
  "Not a document tree",
);

/** The lesson's search snippet (M16). Empty means the first paragraph is used. */
export const lessonDescriptionSchema = v.pipe(
  v.string(),
  v.trim(),
  v.maxLength(LESSON_DESCRIPTION_MAX, `A description has at most ${LESSON_DESCRIPTION_MAX} characters`),
);

/** A same-page anchor: `#` and a slug (lower-case letters, digits, single hyphens), at most 100 characters. */
const ANCHOR_PATTERN = /^#(?=.{1,100}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;

/**
 * The link rule for document lessons: only absolute http(s) and mailto links, paths on this site under /courses/, and
 * same-page anchors made of `#` and a simple slug (`#select-basics`, owner's decision Dec 16, M16; the page gives
 * headings ids). Everything else (javascript:, data:, protocol-relative, other anchors, other site paths) is refused. The server refuses a
 * save with any other link; the page checks the stored tree with the same rule before it draws a link.
 */
export function isAllowedLinkHref(value: unknown) {
  if (typeof value !== "string" || value.length === 0 || value.length > 2000 || value.trim() !== value) return false;
  if (value.startsWith("#")) return ANCHOR_PATTERN.test(value);
  if (value.startsWith("/")) {
    return value.startsWith("/courses/") && !value.includes("..") && !value.includes("\\") && !value.includes("//");
  }
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  return url.protocol === "https:" || url.protocol === "http:" || url.protocol === "mailto:";
}
