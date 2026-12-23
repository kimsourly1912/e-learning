import * as v from "valibot";
import type { ElementNode, Node as ComarkNode } from "comark";
import { IMAGE_ALT_PLACEHOLDER } from "#shared/documents";
import type { DocumentProblem, DocumentProblemCode } from "#shared/documents";
import { DOCUMENT_ELEMENTS, VIDEO_ID_PATTERNS } from "#shared/documents/blocks";
import type { BlockElement } from "#shared/documents/blocks";
import { startsWithLessonFrontMatter } from "#shared/documents/lesson-file";
import { canonicalTableProp, misfitTableProps } from "#shared/documents/table-look";
import { parseDocumentMarkdown, writeDocumentMarkdown } from "#shared/documents/markdown";
import { documentTooLargeError } from "./courses.errors";
import { DOCUMENT_LIMITS, isOwnLessonImage } from "./document.rules";

// The document allowlist (decision 0046). Every save and preview parses the author's Markdown with Comark, walks the
// tree and rebuilds it from the rules below: an element keeps only the props its rule returns, rebuilt by the server,
// never copied. Anything else is a problem, and a save with any problem is refused with the whole list; the one
// automatic change is `#` to `##`. The rebuilt tree is written back to Markdown, so the database holds one canonical
// form. Pure and tested without a database. Heavy (the parser): loaded only on a save, a preview or a missing tree.
//
// What is allowed comes from the block catalog (shared/documents/blocks, M17): its elements, their props and value
// checks, children and parents. SERVER_RULES below adds what only the server knows (checks that need the lesson or
// another prop, props Comark writes itself, the h1 rename) and must name every catalog tag, no more (a test checks).
// The parser settings live in shared/documents/markdown.ts, so the visual editor parses the same way.

type Props = Record<string, unknown>;

interface WalkState {
  /** The lesson whose uploads images may show; null for the public format check, which has no lesson (shape only). */
  lessonId: string | null;
  /**
   * A course file's lesson (M19): gives the upload address a relative image path stands for, or null when the
   * package has no such image. Absent everywhere else, so a lesson file on its own still refuses relative images.
   */
  packageImage?: (src: string) => string | null;
  nodes: number;
  problems: Map<string, DocumentProblem>;
}

interface ReportOptions {
  state: WalkState;
  problem: DocumentProblem;
}

function report(options: ReportOptions) {
  const { state, problem } = options;
  state.problems.set(`${problem.code}|${problem.element}|${problem.detail ?? ""}`, problem);
}

/** Shortens a value shown back to the author. */
function shown(value: unknown) {
  const text = typeof value === "string" ? value : JSON.stringify(value) ?? String(value);
  return text.length > 200 ? `${text.slice(0, 197)}...` : text;
}

interface PropContext {
  tag: string;
  raw: Props;
  state: WalkState;
}

/** Checks one prop: keep this value, skip it quietly, or report the problem. */
type PropRule = (value: unknown, context: PropContext) => { keep: unknown } | "skip" | DocumentProblemCode;

interface ServerRule {
  /** Checks used instead of the catalog's, for what only the server can check. */
  props?: Record<string, PropRule>;
  /** Props Comark itself writes (never the author), dropped without a problem when they hold the expected value. */
  generated?: Record<string, (value: unknown, context: PropContext) => boolean>;
  /** Tag to write instead (h1 becomes h2). */
  rename?: string;
}

const generatedHeadingId = { id: (value: unknown) => typeof value === "string" };

/** Every catalog tag, with what only the server adds. `{}`: the catalog says it all. */
const SERVER_RULES: Record<string, ServerRule> = {
  h1: { generated: generatedHeadingId, rename: "h2" },
  h2: { generated: generatedHeadingId },
  h3: { generated: generatedHeadingId },
  h4: { generated: generatedHeadingId },
  p: {},
  strong: {},
  em: {},
  del: {},
  br: {},
  blockquote: {},
  hr: {},
  ul: {},
  ol: {},
  li: {},
  // Task list checkboxes: written by the task-list plugin, rebuilt in the walk to its exact shape.
  input: {},
  // Cell colours and dropdowns are stored in one spelling, however the author's file wrote them (decision 0082).
  table: { props: { fills: canonicalTableRule("fills"), dropdowns: canonicalTableRule("dropdowns") } },
  thead: {},
  tbody: {},
  tr: {},
  th: {},
  td: {},
  code: {},
  a: {},
  img: {
    props: {
      src: (value, context) => {
        const { lessonId, packageImage } = context.state;
        if (isRelativeImagePath(value)) {
          const uploaded = packageImage?.(value as string);
          // The address must still be one of this lesson's own uploads, like any saved image.
          return uploaded && lessonId !== null && isOwnLessonImage({ src: uploaded, lessonId }) ? { keep: uploaded } : "IMAGE_NOT_UPLOADED";
        }
        // No lesson (the public format check): any lesson upload's shape passes; the save checks the lesson again.
        if (lessonId === null) return catalogCheck({ tag: context.tag, key: "src" })(value, context);
        return isOwnLessonImage({ src: value, lessonId }) ? { keep: value } : "IMAGE_NOT_ALLOWED";
      },
      alt: (value, context) => {
        if (typeof value === "string" && value.trim() === "") return "IMAGE_ALT_MISSING";
        // The editor's Insert image fills this in and selects it: saved unchanged, a screen reader would read it out.
        if (value === IMAGE_ALT_PLACEHOLDER) return "IMAGE_ALT_PLACEHOLDER";
        return catalogCheck({ tag: context.tag, key: "alt" })(value, context);
      },
    },
  },
  pre: {},
  note: {},
  tip: {},
  warning: {},
  caution: {},
  tabs: {},
  "tabs-item": {},
  "code-group": {},
  steps: {},
  prompt: {},
  collapsible: {},
  "video-embed": {
    props: {
      id: (value, context) => {
        const provider = String(context.raw.provider);
        const pattern = Object.hasOwn(VIDEO_ID_PATTERNS, provider) ? VIDEO_ID_PATTERNS[provider as keyof typeof VIDEO_ID_PATTERNS] : undefined;
        if (!pattern) return "skip"; // The provider's own problem is reported.
        return typeof value === "string" && pattern.test(value) ? { keep: value } : "ATTRIBUTE_INVALID";
      },
    },
  },
};

/**
 * A path relative to the file, like `images/a.png` or `./a.png`: what a lesson file written outside the editor holds.
 * No scheme, not a site path, not an anchor. Such an image must be uploaded in the editor (IMAGE_NOT_UPLOADED).
 */
function isRelativeImagePath(value: unknown) {
  return typeof value === "string" && value.trim() !== "" && !/^[a-z][a-z0-9+.-]*:/i.test(value) && !/^[/\\#?]/.test(value);
}

/** The tags the server has a rule for (a test compares them with the catalog). */
export const SERVER_RULE_TAGS: readonly string[] = Object.keys(SERVER_RULES);

interface CatalogCheckOptions {
  tag: string;
  key: string;
}

/** The catalog's check for one prop: its Valibot rule, and the problem a failing value gives. */
function catalogCheck(options: CatalogCheckOptions): PropRule {
  const { tag, key } = options;
  const prop = DOCUMENT_ELEMENTS.get(tag)?.props?.[key];
  if (!prop) throw new Error(`No catalog prop ${tag}.${key}`);
  const invalid = prop.invalid ?? "ATTRIBUTE_INVALID";
  // Arrays are copied: the rebuilt tree never shares a value with the parsed one.
  return (value) => (v.is(prop.schema, value) ? { keep: Array.isArray(value) ? [...value] : value } : invalid);
}

function canonicalTableRule(key: string): PropRule {
  return (value, context) => {
    const result = catalogCheck({ tag: "table", key })(value, context);
    return typeof result === "string" ? result : { keep: canonicalTableProp({ key, value: result.keep }) };
  };
}

/** One element's rule: the catalog's element with the server's additions. */
interface ElementRule {
  element: BlockElement;
  props: Record<string, PropRule>;
  generated?: ServerRule["generated"];
  rename?: string;
  children?: ReadonlySet<string>;
  parents?: ReadonlySet<string>;
}

const RULES: Record<string, ElementRule> = Object.fromEntries(
  [...DOCUMENT_ELEMENTS].map(([tag, element]) => {
    const server = SERVER_RULES[tag] ?? {};
    const props: Record<string, PropRule> = {};
    for (const key of Object.keys(element.props ?? {})) props[key] = server.props?.[key] ?? catalogCheck({ tag, key });
    const rule: ElementRule = {
      element,
      props,
      generated: server.generated,
      rename: server.rename,
      children: element.children ? new Set(element.children) : undefined,
      parents: element.parents ? new Set(element.parents) : undefined,
    };
    return [tag, rule];
  }),
);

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

interface CleanPropsOptions {
  tag: string;
  rule: ElementRule;
  raw: Props;
  state: WalkState;
}

function cleanProps(options: CleanPropsOptions) {
  const { tag, rule, raw, state } = options;
  const props: Props = {};
  const context: PropContext = { tag, raw, state };
  for (const [key, value] of Object.entries(raw)) {
    if (key === "$") continue;
    const generated = rule.generated && Object.hasOwn(rule.generated, key) ? rule.generated[key] : undefined;
    if (generated?.(value, context)) continue;
    const check = Object.hasOwn(rule.props, key) ? rule.props[key] : undefined;
    if (!check) {
      report({ state, problem: { code: "ATTRIBUTE_NOT_ALLOWED", element: tag, detail: key } });
      continue;
    }
    const result = check(value, context);
    if (result === "skip") continue;
    if (typeof result === "string") {
      report({
        state,
        problem: { code: result, element: tag, detail: result === "ATTRIBUTE_INVALID" ? `${key}: ${shown(value)}` : shown(value) },
      });
      continue;
    }
    props[key] = result.keep;
  }
  for (const key of rule.element.required ?? []) {
    if (raw[key] === undefined) report({
      state,
      problem: { code: key === "alt" ? "IMAGE_ALT_MISSING" : "ATTRIBUTE_MISSING", element: tag, detail: key },
    });
  }
  return props;
}

interface CodeBlockOptions {
  props: Props;
  raw: Props;
  children: readonly ComarkNode[];
  state: WalkState;
}

/**
 * A fenced code block: `pre` holding one `code` element with the code as text. Comark puts `class="language-x"` on
 * that `code` for the block's language; nothing else is allowed on it. The rebuilt block keeps the code text only.
 */
function codeBlock(options: CodeBlockOptions): ElementNode {
  const { props, raw, children, state } = options;
  const [code, ...rest] = children;
  const text: string[] = [];
  if (Array.isArray(code) && code[0] === "code" && rest.length === 0) {
    const [, codeProps, ...codeChildren] = code;
    const language = typeof raw.language === "string" ? raw.language : undefined;
    for (const [key, value] of Object.entries(codeProps)) {
      if (key === "$" || (key === "class" && language !== undefined && value === `language-${language}`)) continue;
      report({ state, problem: { code: "ATTRIBUTE_NOT_ALLOWED", element: "code", detail: key } });
    }
    for (const child of codeChildren) {
      count(state);
      if (typeof child === "string") text.push(child);
      else report({ state, problem: { code: "ELEMENT_NOT_ALLOWED", element: String(child[0]), detail: "in pre" } });
    }
  } else {
    report({ state, problem: { code: "ELEMENT_NOT_ALLOWED", element: "pre", detail: "content" } });
  }
  const codeProps: Props = typeof props.language === "string" ? { class: `language-${props.language}` } : {};
  return ["pre", props, ["code", codeProps, text.join("")]];
}

/** Reports the look's props that name columns or cells the table doesn't have. Each prop alone was checked before. */
function checkTableLook(options: { props: Props; raw: Props; sections: readonly ComarkNode[]; state: WalkState }) {
  const { props, raw, sections, state } = options;
  const inside = (nodes: readonly ComarkNode[]) => nodes.flatMap((node) => (typeof node === "string" || node[0] === null ? [] : [node.slice(2) as ComarkNode[]]));
  const cells = inside(sections).flatMap(inside).map((row) => inside(row).length);
  for (const key of misfitTableProps({ look: props, cells })) {
    report({ state, problem: { code: "ATTRIBUTE_INVALID", element: "table", detail: `${key}: ${shown(raw[key])}` } });
  }
}

interface WalkOptions {
  nodes: readonly ComarkNode[];
  parent: string;
  depth: number;
  state: WalkState;
}

function walk(options: WalkOptions): ComarkNode[] {
  const { nodes, parent, depth, state } = options;
  if (depth > DOCUMENT_LIMITS.maxDepth) throw documentTooLargeError();
  const parentRule = RULES[parent];
  const out: ComarkNode[] = [];
  for (const node of nodes) {
    count(state);
    if (typeof node === "string") {
      if (parentRule?.element.noChildren || (parentRule?.element.noText && node.trim() !== "")) report({
        state,
        problem: { code: "ELEMENT_NOT_ALLOWED", element: parent, detail: "content" },
      });
      else out.push(node);
      continue;
    }
    const [tag, raw, ...children] = node;
    if (tag === null) {
      report({ state, problem: { code: "ELEMENT_NOT_ALLOWED", element: "comment" } });
      continue;
    }
    if (HEADING_LEVELS_REFUSED.has(tag)) {
      report({ state, problem: { code: "HEADING_LEVEL_NOT_ALLOWED", element: tag } });
      continue;
    }
    const rule = Object.hasOwn(RULES, tag) ? RULES[tag] : undefined;
    const placed = (!parentRule?.children || parentRule.children.has(tag)) && !parentRule?.element.noChildren && (!rule?.parents || rule.parents.has(parent));
    if (!rule || !placed) {
      report({ state, problem: { code: "ELEMENT_NOT_ALLOWED", element: tag, detail: rule ? `in ${parent}` : undefined } });
      continue;
    }
    if (tag === "input") {
      out.push(checkbox(raw));
      continue;
    }
    const props = cleanProps({ tag, rule, raw, state });
    if (tag === "img" && (props.src === undefined || props.alt === undefined)) continue;
    if (tag === "a" && props.href === undefined) {
      out.push(...walk({ nodes: children, parent, depth: depth + 1, state }));
      continue;
    }
    if (tag === "pre") {
      out.push(codeBlock({ props, raw, children, state }));
      continue;
    }
    const cleanChildren = walk({ nodes: children, parent: tag, depth: depth + 1, state });
    if (tag === "table") checkTableLook({ props, raw, sections: cleanChildren, state });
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
  /**
   * Only for a lesson of a course file (M19): turns a relative image path into the address of the image the import
   * uploads for this lesson (`/files/lesson-images/<lesson id>/<file id>.<ext>`), which the rule above then accepts as
   * the lesson's own. Null keeps IMAGE_NOT_UPLOADED.
   */
  packageImage?: (src: string) => string | null;
}

async function check(options: { markdown: string; lessonId: string | null; packageImage?: (src: string) => string | null }): Promise<CheckedDocument> {
  const { markdown, lessonId, packageImage } = options;
  if (markdown.length > DOCUMENT_LIMITS.maxLength) throw documentTooLargeError();
  const tree = await parseDocumentMarkdown(markdown);
  const state: WalkState = { lessonId, packageImage, nodes: 0, problems: new Map() };
  // A lesson file pasted or sent whole: its front matter would be stored as a divider and a heading (M18).
  if (startsWithLessonFrontMatter(markdown)) report({
    state,
    problem: { code: "FRONT_MATTER_IN_BODY", element: "front-matter" },
  });
  const nodes = walk({ nodes: tree.nodes, parent: "root", depth: 1, state });
  const canonical = await writeDocumentMarkdown(nodes);
  // The stored form is what the table CHECK measures: escaping (`[` to `\[`) can push a body under the limit over it.
  if (canonical.length > DOCUMENT_LIMITS.maxLength) throw documentTooLargeError();
  return { markdown: canonical, nodes, problems: [...state.problems.values()] };
}

/**
 * Parses and checks the author's Markdown. Throws 400 DOCUMENT_TOO_LARGE past the limits (length of the text sent and
 * of the canonical text stored, which escaping can make longer; depth; nodes).
 * Returns the canonical Markdown, the rebuilt tree and the problems (empty when the document may be saved).
 */
export async function checkMarkdown(options: CheckMarkdownOptions): Promise<CheckedDocument> {
  const { markdown, lessonId, packageImage } = options;
  return check({ markdown, lessonId, packageImage });
}

/**
 * The same check for a lesson file's body when there is no lesson (the public format check, M18): every rule as a
 * save, except that an image passes by the shape of a lesson upload, since there is no lesson to own it. A real save
 * checks again with checkMarkdown.
 */
export async function checkFormatMarkdown(options: { markdown: string }): Promise<CheckedDocument> {
  const { markdown } = options;
  return check({ markdown, lessonId: null });
}
