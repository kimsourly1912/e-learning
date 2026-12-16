import { createMarkdownParser, defineComarkPlugin } from "comark";
import type { ElementNode, Node as ComarkNode } from "comark";
import { markdownItComponents } from "comark/plugins/components";
import taskList from "comark/plugins/task-list";
import { renderMarkdown } from "comark/render";
import { VIMEO_ID_PATTERN, YOUTUBE_ID_PATTERN } from "#shared/courses";
import { CODE_LANGUAGES, IMAGE_ALT_PLACEHOLDER, isAllowedLinkHref } from "#shared/documents";
import type { DocumentProblem, DocumentProblemCode } from "#shared/documents";
import { documentTooLargeError } from "./courses.errors";
import { DOCUMENT_LIMITS, isOwnLessonImage } from "./document.rules";

// The document allowlist (decision 0046). Every save and preview parses the author's Markdown with Comark, walks the
// tree and rebuilds it from the rules below: an element keeps only the props its rule returns, rebuilt by the server,
// never copied. Anything else is a problem, and a save with any problem is refused with the whole list; the one
// automatic change is `#` to `##`. The rebuilt tree is written back to Markdown, so the database holds one canonical
// form. Pure and tested without a database. Heavy (the parser): loaded only on a save, a preview or a missing tree.
//
// Why the parser is set up this way (docs/spikes/markdown-documents.md):
// - Default plugins off: the `html` plugin would turn `<script>` into an element. Off, HTML stays text, as do
//   `{.class}` attributes, `:binding` props on plain Markdown and YAML frontmatter (`---` becomes a divider).
// - Components block-only: the inline rules would turn ordinary text like `arr[0]` or `:smile:` into components.
// - No auto-close: a save must not quietly close an open `**`.

const blockComponents = defineComarkPlugin(() => ({
  name: "components",
  markdownItPlugins: [
    (md: Parameters<typeof markdownItComponents>[0]) => {
      markdownItComponents(md);
      md.inline.ruler.disable(["comark_inline_component", "comark_inline_span"]);
    },
  ],
}));

let parser: ReturnType<typeof createMarkdownParser> | undefined;

function parse(markdown: string) {
  parser ??= createMarkdownParser({ registerDefaultPlugins: false, autoClose: false, plugins: [blockComponents(), taskList()] });
  return parser(markdown);
}

type Props = Record<string, unknown>;

interface WalkState {
  lessonId: string;
  nodes: number;
  problems: Map<string, DocumentProblem>;
}

function report(state: WalkState, problem: DocumentProblem) {
  state.problems.set(`${problem.code}|${problem.element}|${problem.detail ?? ""}`, problem);
}

const LANGUAGES = new Set<string>(CODE_LANGUAGES);
const ALIGN_STYLES = new Set(["text-align:left", "text-align:center", "text-align:right"]);
const STEP_LEVELS = new Set(["2", "3", "4"]);
const VIDEO_ID_PATTERNS: Record<string, RegExp> = {
  youtube: YOUTUBE_ID_PATTERN,
  vimeo: VIMEO_ID_PATTERN,
};

/** Shortens a value shown back to the author. */
function shown(value: unknown) {
  const text = typeof value === "string" ? value : JSON.stringify(value) ?? String(value);
  return text.length > 200 ? `${text.slice(0, 197)}...` : text;
}

/** A text prop of 1 to `max` characters, without line breaks. */
function isShortText(value: unknown, max: number) {
  return typeof value === "string" && value.trim().length > 0 && value.length <= max && !/[\r\n]/.test(value);
}

interface PropContext {
  tag: string;
  raw: Props;
  state: WalkState;
}

/** Copies the allowed props after checking each one; reports every other prop. Internal `$` data is ignored. */
type PropRule = (value: unknown, context: PropContext) => { keep: unknown } | "skip" | DocumentProblemCode;

function textProp(max: number): PropRule {
  return (value) => (isShortText(value, max) ? { keep: value } : "ATTRIBUTE_INVALID");
}

interface ElementRule {
  /** Allowed props and their checks. A prop not listed is ATTRIBUTE_NOT_ALLOWED. */
  props?: Record<string, PropRule>;
  /** Props Comark itself writes (never the author), dropped without a problem when they hold the expected value. */
  generated?: Record<string, (value: unknown, context: PropContext) => boolean>;
  required?: string[];
  /** The only element tags allowed as children (text is always allowed unless `noChildren`). */
  children?: Set<string>;
  noChildren?: boolean;
  /** Holds only the elements in `children`, no loose text (tabs, code groups). */
  noText?: boolean;
  /** Parents this element may sit in. */
  parents?: Set<string>;
  /** Tag to write instead (h1 becomes h2). */
  rename?: string;
}

const generatedHeadingId = { id: (value: unknown) => typeof value === "string" };

const RULES: Record<string, ElementRule> = {
  h1: { generated: generatedHeadingId, rename: "h2" },
  h2: { generated: generatedHeadingId },
  h3: { generated: generatedHeadingId },
  h4: { generated: generatedHeadingId },
  p: {},
  strong: {},
  em: {},
  del: {},
  br: { noChildren: true },
  blockquote: {},
  hr: { noChildren: true },
  // Task lists: Comark marks the list and its items with these classes (and reads them back to write `- [ ]`).
  ul: { props: { class: (value) => (value === "contains-task-list" ? { keep: value } : "ATTRIBUTE_INVALID") } },
  ol: { props: { start: (value) => (typeof value === "string" && /^\d{1,9}$/.test(value) ? { keep: value } : "ATTRIBUTE_INVALID") } },
  li: { props: { class: (value) => (value === "task-list-item" ? { keep: value } : "ATTRIBUTE_INVALID") } },
  // Task list checkboxes: written by the task-list plugin, rebuilt below to its exact shape.
  input: { parents: new Set(["li"]) },
  table: { children: new Set(["thead", "tbody"]) },
  thead: { children: new Set(["tr"]) },
  tbody: { children: new Set(["tr"]) },
  tr: { children: new Set(["th", "td"]) },
  th: { props: { style: (value) => (ALIGN_STYLES.has(value as string) ? { keep: value } : "ATTRIBUTE_INVALID") } },
  td: { props: { style: (value) => (ALIGN_STYLES.has(value as string) ? { keep: value } : "ATTRIBUTE_INVALID") } },
  // Inline code. A code block's own `code` element is handled with its `pre` (codeBlock below).
  code: { children: new Set() },
  a: {
    required: ["href"],
    props: { href: (value) => (isAllowedLinkHref(value) ? { keep: value } : "LINK_NOT_ALLOWED") },
  },
  img: {
    required: ["src", "alt"],
    noChildren: true,
    props: {
      src: (value, context) => (isOwnLessonImage(value, context.state.lessonId) ? { keep: value } : "IMAGE_NOT_ALLOWED"),
      alt: (value) => {
        if (typeof value === "string" && value.trim() === "") return "IMAGE_ALT_MISSING";
        // The editor's Insert image fills this in and selects it: saved unchanged, a screen reader would read it out.
        if (value === IMAGE_ALT_PLACEHOLDER) return "IMAGE_ALT_PLACEHOLDER";
        return isShortText(value, 300) ? { keep: value } : "ATTRIBUTE_INVALID";
      },
      title: textProp(300),
    },
  },
  pre: {
    children: new Set(["code"]),
    props: {
      language: (value) => (typeof value === "string" && LANGUAGES.has(value) ? { keep: value } : "CODE_LANGUAGE_NOT_ALLOWED"),
      filename: textProp(100),
      highlights: (value) =>
        Array.isArray(value) && value.length <= 1000 && value.every((line) => Number.isSafeInteger(line) && line >= 1 && line <= 100_000)
          ? { keep: [...value] }
          : "ATTRIBUTE_INVALID",
    },
  },
  note: {},
  tip: {},
  warning: {},
  caution: {},
  tabs: { children: new Set(["tabs-item"]), noText: true },
  "tabs-item": { parents: new Set(["tabs"]), required: ["label"], props: { label: textProp(40) } },
  "code-group": { children: new Set(["pre"]), noText: true },
  steps: { props: { level: (value) => (STEP_LEVELS.has(value as string) ? { keep: value } : "ATTRIBUTE_INVALID") } },
  prompt: { props: { description: textProp(120) } },
  collapsible: { props: { name: textProp(40) } },
  "video-embed": {
    noChildren: true,
    required: ["provider", "id"],
    props: {
      provider: (value) => (typeof value === "string" && Object.hasOwn(VIDEO_ID_PATTERNS, value) ? { keep: value } : "ATTRIBUTE_INVALID"),
      id: (value, context) => {
        const pattern = VIDEO_ID_PATTERNS[String(context.raw.provider)];
        if (!pattern) return "skip"; // The provider's own problem is reported.
        return typeof value === "string" && pattern.test(value) ? { keep: value } : "ATTRIBUTE_INVALID";
      },
      title: textProp(120),
    },
  },
};

const HEADING_LEVELS_REFUSED = new Set(["h5", "h6"]);

function count(state: WalkState) {
  state.nodes += 1;
  if (state.nodes > DOCUMENT_LIMITS.maxNodes) throw documentTooLargeError();
}

/** The task-list checkbox, rebuilt to the exact shape Comark writes (and reads back). */
function checkbox(raw: Props): ElementNode {
  const props: Props = { class: "task-list-item-checkbox", type: "checkbox", ":disabled": "true" };
  if (raw[":checked"] === "true") props[":checked"] = "true";
  return ["input", props];
}

function cleanProps(tag: string, rule: ElementRule, raw: Props, state: WalkState) {
  const props: Props = {};
  const context: PropContext = { tag, raw, state };
  for (const [key, value] of Object.entries(raw)) {
    if (key === "$") continue;
    const generated = rule.generated && Object.hasOwn(rule.generated, key) ? rule.generated[key] : undefined;
    if (generated?.(value, context)) continue;
    const check = rule.props && Object.hasOwn(rule.props, key) ? rule.props[key] : undefined;
    if (!check) {
      report(state, { code: "ATTRIBUTE_NOT_ALLOWED", element: tag, detail: key });
      continue;
    }
    const result = check(value, context);
    if (result === "skip") continue;
    if (typeof result === "string") {
      report(state, { code: result, element: tag, detail: result === "ATTRIBUTE_INVALID" ? `${key}: ${shown(value)}` : shown(value) });
      continue;
    }
    props[key] = result.keep;
  }
  for (const key of rule.required ?? []) {
    if (raw[key] === undefined) report(state, { code: key === "alt" ? "IMAGE_ALT_MISSING" : "ATTRIBUTE_MISSING", element: tag, detail: key });
  }
  return props;
}

/**
 * A fenced code block: `pre` holding one `code` element with the code as text. Comark puts `class="language-x"` on
 * that `code` for the block's language; nothing else is allowed on it. The rebuilt block keeps the code text only.
 */
function codeBlock(props: Props, raw: Props, children: readonly ComarkNode[], state: WalkState): ElementNode {
  const [code, ...rest] = children;
  const text: string[] = [];
  if (Array.isArray(code) && code[0] === "code" && rest.length === 0) {
    const [, codeProps, ...codeChildren] = code;
    const language = typeof raw.language === "string" ? raw.language : undefined;
    for (const [key, value] of Object.entries(codeProps)) {
      if (key === "$" || (key === "class" && language !== undefined && value === `language-${language}`)) continue;
      report(state, { code: "ATTRIBUTE_NOT_ALLOWED", element: "code", detail: key });
    }
    for (const child of codeChildren) {
      count(state);
      if (typeof child === "string") text.push(child);
      else report(state, { code: "ELEMENT_NOT_ALLOWED", element: String(child[0]), detail: "in pre" });
    }
  } else {
    report(state, { code: "ELEMENT_NOT_ALLOWED", element: "pre", detail: "content" });
  }
  const codeProps: Props = typeof props.language === "string" ? { class: `language-${props.language}` } : {};
  return ["pre", props, ["code", codeProps, text.join("")]];
}

function walk(nodes: readonly ComarkNode[], parent: string, depth: number, state: WalkState): ComarkNode[] {
  if (depth > DOCUMENT_LIMITS.maxDepth) throw documentTooLargeError();
  const parentRule = RULES[parent];
  const out: ComarkNode[] = [];
  for (const node of nodes) {
    count(state);
    if (typeof node === "string") {
      if (parentRule?.noChildren || (parentRule?.noText && node.trim() !== "")) report(state, { code: "ELEMENT_NOT_ALLOWED", element: parent, detail: "content" });
      else out.push(node);
      continue;
    }
    const [tag, raw, ...children] = node;
    if (tag === null) {
      report(state, { code: "ELEMENT_NOT_ALLOWED", element: "comment" });
      continue;
    }
    if (HEADING_LEVELS_REFUSED.has(tag)) {
      report(state, { code: "HEADING_LEVEL_NOT_ALLOWED", element: tag });
      continue;
    }
    const rule = Object.hasOwn(RULES, tag) ? RULES[tag] : undefined;
    const placed = (!parentRule?.children || parentRule.children.has(tag)) && !parentRule?.noChildren && (!rule?.parents || rule.parents.has(parent));
    if (!rule || !placed) {
      report(state, { code: "ELEMENT_NOT_ALLOWED", element: tag, detail: rule ? `in ${parent}` : undefined });
      continue;
    }
    if (tag === "input") {
      out.push(checkbox(raw));
      continue;
    }
    const props = cleanProps(tag, rule, raw, state);
    if (tag === "img" && (props.src === undefined || props.alt === undefined)) continue;
    if (tag === "a" && props.href === undefined) {
      out.push(...walk(children, parent, depth + 1, state));
      continue;
    }
    if (tag === "pre") {
      out.push(codeBlock(props, raw, children, state));
      continue;
    }
    const cleanChildren = walk(children, tag, depth + 1, state);
    out.push([rule.rename ?? tag, props, ...cleanChildren]);
  }
  return out;
}

export interface CheckedDocument {
  /** The canonical Markdown to store: the rebuilt tree written back. Only stored when `problems` is empty. */
  markdown: string;
  /** The rebuilt tree in Comark's shape (anything not allowed left out), for the render tree. */
  nodes: ComarkNode[];
  /** Every problem found, each once. A save with any problem is refused. */
  problems: DocumentProblem[];
}

export interface CheckMarkdownOptions {
  markdown: string;
  /** Images may only show this lesson's uploads. */
  lessonId: string;
}

/**
 * Parses and checks the author's Markdown. Throws 400 DOCUMENT_TOO_LARGE past the limits (length of the text sent and
 * of the canonical text stored, which escaping can make longer; depth; nodes).
 * Returns the canonical Markdown, the rebuilt tree and the problems (empty when the document may be saved).
 */
export async function checkMarkdown(options: CheckMarkdownOptions): Promise<CheckedDocument> {
  const { markdown, lessonId } = options;
  if (markdown.length > DOCUMENT_LIMITS.maxLength) throw documentTooLargeError();
  const tree = await parse(markdown);
  const state: WalkState = { lessonId, nodes: 0, problems: new Map() };
  const nodes = walk(tree.nodes, "root", 1, state);
  const canonical = nodes.length === 0 ? "" : `${(await renderMarkdown({ nodes })).trimEnd()}\n`;
  // The stored form is what the table CHECK measures: escaping (`[` to `\[`) can push a body under the limit over it.
  if (canonical.length > DOCUMENT_LIMITS.maxLength) throw documentTooLargeError();
  return { markdown: canonical, nodes, problems: [...state.problems.values()] };
}
