import { createJavaScriptRawEngine } from "shiki/engine/javascript";
import { createHighlighterCoreSync } from "shiki/core";
import type { HighlighterCore, ThemedToken } from "shiki/core";
import bash from "@shikijs/langs-precompiled/shellscript";
import css from "@shikijs/langs-precompiled/css";
import diff from "@shikijs/langs-precompiled/diff";
import html from "@shikijs/langs-precompiled/html";
import javascript from "@shikijs/langs-precompiled/javascript";
import json from "@shikijs/langs-precompiled/json";
import markdown from "@shikijs/langs-precompiled/markdown";
import sql from "@shikijs/langs-precompiled/sql";
import typescript from "@shikijs/langs-precompiled/typescript";
import vue from "@shikijs/langs-precompiled/vue";
import yaml from "@shikijs/langs-precompiled/yaml";
import githubDark from "shiki/themes/github-dark.mjs";
import githubLight from "shiki/themes/github-light.mjs";
import type { ElementNode, Node as ComarkNode } from "comark";
import { slugFromTitle } from "#shared/courses";
import { isAllowedLinkHref } from "#shared/documents";
import type { CodeLanguage, DocumentTree, DocumentTreeElement, DocumentTreeNode } from "#shared/documents";
import { DOCUMENT_TREE_FORMAT } from "./document.rules";

// The render tree (decision 0046): the checked Comark tree with code blocks highlighted, in the shape the browser
// renders (shared/documents/index.ts DocumentTree). Built on save, in preview and when a stored tree is missing, never on a
// plain page render: the first highlight in a new isolate costs hundreds of ms CPU (docs/spikes/markdown-documents.md).
// Shiki core with precompiled grammars and the raw JavaScript engine (no WASM, no regex conversion at run time).
// Pure: no I/O.

/** Each allowed language and the grammar it uses; `text` and `mermaid` (and no language) are not highlighted. */
const GRAMMARS: Record<Exclude<CodeLanguage, "text" | "mermaid">, string> = {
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
};

let highlighter: HighlighterCore | undefined;

function getHighlighter() {
  highlighter ??= createHighlighterCoreSync({
    themes: [githubLight, githubDark],
    langs: [typescript, javascript, vue, html, css, json, bash, sql, yaml, diff, markdown],
    engine: createJavaScriptRawEngine(),
  });
  return highlighter;
}

function grammarOf(language: unknown) {
  return typeof language === "string" && Object.hasOwn(GRAMMARS, language) ? GRAMMARS[language as keyof typeof GRAMMARS] : undefined;
}

function tokenStyle(token: ThemedToken) {
  const style = token.htmlStyle ?? {};
  return Object.entries(style).map(([key, value]) => `${key}:${value}`).join(";");
}

/** The lines of a code block: highlighted token spans, or plain text when the language has no grammar. */
function codeLines(code: string, language: unknown): DocumentTreeNode[][] {
  const grammar = grammarOf(language);
  if (!grammar) return code.split("\n").map((line) => (line ? [line] : []));
  const { tokens } = getHighlighter().codeToTokens(code, {
    lang: grammar,
    themes: { light: "github-light", dark: "github-dark" },
    defaultColor: false,
  });
  return tokens.map((line) => line.map((token): DocumentTreeNode => {
    const style = tokenStyle(token);
    return style ? ["span", { style }, token.content] : token.content;
  }));
}

function codeBlockNode(node: ElementNode): DocumentTreeElement {
  const [, props, codeElement] = node;
  const code = Array.isArray(codeElement) ? codeElement.slice(2).filter((child): child is string => typeof child === "string").join("") : "";
  const highlights = new Set(Array.isArray(props.highlights) ? (props.highlights as number[]) : []);
  const out: DocumentTreeNode[] = [];
  codeLines(code, props.language).forEach((tokens, index) => {
    if (index > 0) out.push("\n");
    out.push(["span", { class: highlights.has(index + 1) ? "line highlight" : "line" }, ...tokens]);
  });
  const treeProps: Record<string, unknown> = { code };
  if (typeof props.language === "string") treeProps.language = props.language;
  if (typeof props.filename === "string") treeProps.filename = props.filename;
  if (highlights.size > 0) treeProps.highlights = [...highlights];
  if (props.language === "mermaid") return ["pre", treeProps, ["code", {}, code]];
  return ["pre", treeProps, ["code", {}, ...out]];
}

/** The task-list checkbox for the browser: plain booleans instead of Comark's bindings and classes. */
function checkboxNode(node: ElementNode): DocumentTreeElement {
  return ["input", { type: "checkbox", disabled: true, checked: node[1][":checked"] === "true" }];
}

/** Props Comark writes for Markdown round trips that the browser doesn't need. */
const MARKDOWN_ONLY_PROPS: Record<string, string[]> = { ul: ["class"], li: ["class"] };

/** Heading levels that get an id, so a `#slug` link can jump to them. */
const HEADING_TAGS = new Set(["h2", "h3", "h4"]);

/** Heading ids start with this, so they never clash with an id the page itself uses. */
export const HEADING_ID_PREFIX = "section-";

/** Heading slugs are cut here, so `#section-<slug>-<n>` stays inside the link rule's 100 characters. */
const HEADING_SLUG_MAX = 80;

/** The text of a node and its children, in order. */
function textOf(node: ComarkNode): string {
  if (typeof node === "string") return node;
  const [, , ...children] = node;
  return children.map(textOf).join("");
}

/** The slug of a heading's text, the same rule as lesson slugs (`## Select basics` -> `select-basics`), cut at 80. */
export function headingSlug(text: string) {
  return slugFromTitle(text).slice(0, HEADING_SLUG_MAX).replace(/-+$/g, "");
}

/** Per tree: the heading ids given so far, so a repeat gets `-2`, `-3`. */
interface TreeContext {
  headingIds: Set<string>;
}

function headingId(node: ElementNode, context: TreeContext) {
  const slug = headingSlug(textOf(node));
  if (!slug) return undefined;
  const base = `${HEADING_ID_PREFIX}${slug}`;
  let id = base;
  for (let count = 2; context.headingIds.has(id); count += 1) id = `${base}-${count}`;
  context.headingIds.add(id);
  return id;
}

/**
 * A same-page link `#select-basics` points at the heading id `section-select-basics`. One that would grow past the
 * link rule (an anchor too long for any heading id) is left as written: it jumps nowhere, as before.
 */
function linkHref(href: unknown) {
  if (typeof href !== "string" || !href.startsWith("#")) return href;
  const rewritten = `#${HEADING_ID_PREFIX}${href.slice(1)}`;
  return isAllowedLinkHref(rewritten) ? rewritten : href;
}

function toTreeNode(node: ComarkNode, context: TreeContext): DocumentTreeNode | null {
  if (typeof node === "string") return node;
  const [tag, props, ...children] = node;
  if (tag === null) return null;
  if (tag === "pre") return codeBlockNode(node);
  if (tag === "input") return checkboxNode(node);
  const dropped = new Set(["$", ...(MARKDOWN_ONLY_PROPS[tag] ?? [])]);
  const treeProps: Record<string, unknown> = Object.fromEntries(Object.entries(props).filter(([key]) => !dropped.has(key)));
  if (HEADING_TAGS.has(tag)) {
    // The server names headings, never the author (markdown.rules.ts drops Comark's own ids).
    delete treeProps.id;
    const id = headingId(node, context);
    if (id) treeProps.id = id;
  }
  if (tag === "a" && "href" in treeProps) treeProps.href = linkHref(treeProps.href);
  const treeChildren = children.map((child) => toTreeNode(child, context)).filter((child): child is DocumentTreeNode => child !== null);
  return [tag, treeProps, ...treeChildren];
}

/** The render tree of a checked document (markdown.rules.ts checkMarkdown's `nodes`). */
export function buildDocumentTree(nodes: readonly ComarkNode[]): DocumentTree {
  const context: TreeContext = { headingIds: new Set() };
  return {
    format: DOCUMENT_TREE_FORMAT,
    nodes: nodes.map((node) => toTreeNode(node, context)).filter((node): node is DocumentTreeNode => node !== null),
  };
}
