// The public docs pages (decision 0074): content/docs/<id>.md is the one source. `pnpm format:build` puts the limits,
// scopes and key days from the code into it, checks it like a lesson, and writes under shared/docs-pages/generated/ the
// render tree for the page and the Markdown the server answers with. test/unit/docs-pages.test.ts fails while a
// committed copy is stale. Pure but for reading content/docs: nothing here runs on a request.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse as parseYaml } from "yaml";
import { RECENT_SIGN_IN_MS } from "#server/features/accounts/accounts.rules";
import { buildDocumentTree, HEADING_ID_PREFIX } from "#server/features/courses/document-tree.rules";
import { checkFormatMarkdown } from "#server/features/courses/markdown.rules";
import { COURSE_PAGE_SIZE } from "#server/features/courses/courses.service";
import { API_KEY_CALLS_PER_HOUR, API_KEY_END_EMAIL_DAYS, API_KEY_EXPIRY_DAYS, API_KEY_EXPIRY_DEFAULT_DAYS, API_KEY_MAX_ACTIVE } from "#shared/api-keys";
import { DOCS_PAGES, DOCS_SITE_PLACEHOLDER } from "#shared/docs-pages/pages";
import type { DocsPageId } from "#shared/docs-pages/pages";
import type { DocsHeading, DocsPageTree } from "#shared/docs-pages/types";
import { DEVICE_CODE_SECONDS, UPLOAD_TOKEN_SECONDS } from "#shared/device-grants";
import { COURSE_LIMIT_WORDS } from "#shared/documents/course-file";
import type { DocumentTreeNode } from "#shared/documents";

const ROOT = resolve(import.meta.dirname, "..");

/**
 * Code languages a docs page may use that lessons don't have (adding them would change lesson/v1). The page draws them
 * as plain text; the Markdown answer keeps the real name.
 */
const PLAIN_LANGUAGES = ["python", "powershell"];

export interface DocsFactsOptions {
  /** Calls a minute per IP that production's RATE_LIMIT_API allows. */
  apiCallsPerMinutePerIp: number;
  /** Calls a minute per IP that production's RATE_LIMIT_COURSE_FORMAT allows. */
  checkCallsPerMinutePerIp: number;
}

function orWords(days: readonly number[]) {
  return days.length < 2 ? days.join("") : `${days.slice(0, -1).join(", ")} or ${days.at(-1)}`;
}

/** What `{{name}}` in content/docs stands for. */
export function docsFacts(options: DocsFactsOptions) {
  return {
    apiCallsPerMinute: String(options.apiCallsPerMinutePerIp),
    checkCallsPerMinute: String(options.checkCallsPerMinutePerIp),
    keyCallsPerHour: String(API_KEY_CALLS_PER_HOUR),
    keyDays: orWords(API_KEY_EXPIRY_DAYS),
    keyEndEmailDays: String(API_KEY_END_EMAIL_DAYS),
    keyEmailedDays: orWords(API_KEY_EXPIRY_DAYS.filter((days) => days > API_KEY_END_EMAIL_DAYS)),
    keyNotEmailedDays: orWords(API_KEY_EXPIRY_DAYS.filter((days) => days <= API_KEY_END_EMAIL_DAYS)),
    keyDefaultDays: String(API_KEY_EXPIRY_DEFAULT_DAYS),
    maxKeys: String(API_KEY_MAX_ACTIVE),
    maxUpload: COURSE_LIMIT_WORDS.package,
    coursesPerPage: String(COURSE_PAGE_SIZE),
    signInHours: String(RECENT_SIGN_IN_MS / (60 * 60 * 1000)),
    codeMinutes: String(DEVICE_CODE_SECONDS / 60),
    tokenMinutes: String(UPLOAD_TOKEN_SECONDS / 60),
  };
}

interface FillFactsOptions {
  text: string;
  facts: Record<string, string>;
  file: string;
}

function fillFacts(options: FillFactsOptions) {
  const { text, facts, file } = options;
  return text.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => {
    if (!Object.hasOwn(facts, name)) throw new Error(`${file}: unknown {{${name}}}`);
    return facts[name]!;
  });
}

/** The source's front matter (title, description) and body. */
export function parseDocsSource(options: { text: string; file: string }) {
  const { text, file } = options;
  const match = /^---\n([\s\S]*?)\n---\n+([\s\S]*)$/.exec(text.replace(/\r\n/g, "\n"));
  const frontMatter = match ? parseYaml(match[1]!) as { title?: unknown; description?: unknown } : undefined;
  if (!match || typeof frontMatter?.title !== "string" || typeof frontMatter.description !== "string") {
    throw new Error(`${file}: needs front matter with a title and a description`);
  }
  return { title: frontMatter.title, description: frontMatter.description, body: match[2]!.trimEnd() };
}

function plainFences(markdown: string) {
  return markdown.replace(new RegExp(`^\`\`\`(${PLAIN_LANGUAGES.join("|")})$`, "gm"), "```text");
}

function textOf(node: DocumentTreeNode): string {
  if (typeof node === "string") return node;
  const [, , ...children] = node;
  return children.map(textOf).join("");
}

function headingsOf(nodes: readonly DocumentTreeNode[]): DocsHeading[] {
  return nodes.flatMap((node) => {
    if (typeof node === "string" || (node[0] !== "h2" && node[0] !== "h3")) return [];
    return [{ id: String(node[1].id), text: textOf(node), level: node[0] === "h2" ? 2 as const : 3 as const }];
  });
}

/** A link to another docs page's heading (`.../docs#make-a-key`) gets the id the server gave that heading. */
function headingLinks(node: DocumentTreeNode): DocumentTreeNode {
  if (typeof node === "string") return node;
  const [tag, props, ...children] = node;
  const link = tag === "a" ? String(props.href) : "";
  const page = Object.values(DOCS_PAGES).find((entry) => link.startsWith(`${DOCS_SITE_PLACEHOLDER}${entry.path}#`));
  const href = page ? link.replace("#", `#${HEADING_ID_PREFIX}`) : undefined;
  return [tag, href ? { ...props, href } : props, ...children.map(headingLinks)];
}

/** How far a `#rrggbb` colour is from the white of a light code block (WCAG contrast ratio). */
function contrastOnWhite(color: string) {
  const [red, green, blue] = [1, 3, 5].map((at) => {
    const channel = Number.parseInt(color.slice(at, at + 2), 16) / 255;
    return channel <= 0.040_45 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 1.05 / (0.2126 * red! + 0.7152 * green! + 0.0722 * blue! + 0.05);
}

function hardToRead(node: DocumentTreeNode): boolean {
  if (typeof node === "string") return false;
  const [, props, ...children] = node;
  const light = /--shiki-light:(#[0-9a-f]{6})/i.exec(String(props.style ?? ""))?.[1];
  return (light !== undefined && contrastOnWhite(light) < 4.5) || children.some(hardToRead);
}

/**
 * A code block with a colour under 4.5:1 on the light theme (the lesson theme has one) is drawn without colours here,
 * so the docs pages pass the contrast check. Lessons keep their colours; axe checks both themes in e2e.
 */
function readableCode(node: DocumentTreeNode): DocumentTreeNode {
  if (typeof node === "string" || node[0] !== "pre" || !hardToRead(node)) return node;
  const [tag, props] = node;
  const lines = String(props.code).split("\n").flatMap((line, index): DocumentTreeNode[] => [...(index > 0 ? ["\n"] : []), ["span", { class: "line" }, line]]);
  return [tag, props, ["code", {}, ...lines]];
}

interface BuildPageOptions {
  id: DocsPageId;
  /** The text of content/docs/<id>.md. */
  text: string;
  facts: Record<string, string>;
}

export async function buildDocsPage(options: BuildPageOptions) {
  const { id, text, facts } = options;
  const file = `content/docs/${id}.md`;
  const { title, description, body } = parseDocsSource({ text: fillFacts({ text, facts, file }), file });
  const checked = await checkFormatMarkdown({ markdown: `${plainFences(body)}\n` });
  if (checked.problems.length > 0) throw new Error(`${file}: ${JSON.stringify(checked.problems)}`);
  const tree = buildDocumentTree(checked.nodes);
  const page: DocsPageTree = { title, description, headings: headingsOf(tree.nodes), tree: { ...tree, nodes: tree.nodes.map(headingLinks).map(readableCode) } };
  return { page, markdown: `# ${title}\n\n${description}\n\n${body}\n` };
}

export const DOCS_GENERATED_FOLDER = "shared/docs-pages/generated";

/** Every generated file by its path. */
export async function buildDocsPages(options: DocsFactsOptions) {
  const facts = docsFacts(options);
  const files: Record<string, string> = {};
  for (const id of Object.keys(DOCS_PAGES) as DocsPageId[]) {
    const { page, markdown } = await buildDocsPage({ id, text: readFileSync(resolve(ROOT, "content/docs", `${id}.md`), "utf8"), facts });
    files[`${DOCS_GENERATED_FOLDER}/${id}.tree.json`] = `${JSON.stringify(page)}\n`;
    files[`${DOCS_GENERATED_FOLDER}/${id}.text.json`] = `${JSON.stringify({ markdown })}\n`;
  }
  return files;
}
