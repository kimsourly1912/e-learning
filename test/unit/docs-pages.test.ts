import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { COURSE_CHECK_MAX_BYTES } from "#server/features/lesson-format/lesson-format.rules";
import {
  API_KEY_CALLS_PER_HOUR,
  API_KEY_EXPIRY_DAYS,
  API_KEY_EXPIRY_DEFAULT_DAYS,
  API_KEY_MAX_ACTIVE,
  COURSE_IMPORT_API_PATH,
  COURSE_LIST_API_PATH,
  COURSE_REPLACE_API_PATH,
} from "#shared/api-keys";
import { fillSiteUrl } from "#shared/docs-pages/fill";
import { DOCS_PAGES, DOCS_SITE_PLACEHOLDER } from "#shared/docs-pages/pages";
import type { DocsPageId } from "#shared/docs-pages/pages";
import type { DocsPageTree } from "#shared/docs-pages/types";
import type { DocumentTreeNode } from "#shared/documents";
import { COURSE_FILE_LIMITS, COURSE_FORMAT_CHECK_PATH, COURSE_LIMIT_WORDS } from "#shared/documents/course-file";
import { buildDocsPages, DOCS_GENERATED_FOLDER } from "../../scripts/docs-pages.ts";
import { productionCallsPerMinute, productionSiteUrl } from "../../scripts/worker-config.ts";

// The public docs pages (decision 0074): the committed files are fresh, the facts are the code's, and the page and its
// Markdown say the same.

const ROOT = resolve(import.meta.dirname, "../..");
const IDS = Object.keys(DOCS_PAGES) as DocsPageId[];
const apiCalls = productionCallsPerMinute({ name: "RATE_LIMIT_API" });
const checkCalls = productionCallsPerMinute({ name: "RATE_LIMIT_COURSE_FORMAT" });
const files = await buildDocsPages({ apiCallsPerMinutePerIp: apiCalls, checkCallsPerMinutePerIp: checkCalls });

const read = (path: string) => readFileSync(resolve(ROOT, path), "utf8");
const pageOf = (id: DocsPageId) => JSON.parse(files[`${DOCS_GENERATED_FOLDER}/${id}.tree.json`]!) as DocsPageTree;
const markdownOf = (id: DocsPageId) => (JSON.parse(files[`${DOCS_GENERATED_FOLDER}/${id}.text.json`]!) as { markdown: string }).markdown;

function textOf(node: DocumentTreeNode): string {
  if (typeof node === "string") return node;
  return node.slice(2).map((child) => textOf(child as DocumentTreeNode)).join("");
}

/** Every element of the tree, in order. */
function elements(nodes: readonly DocumentTreeNode[]): Exclude<DocumentTreeNode, string>[] {
  return nodes.flatMap((node) => (typeof node === "string" ? [] : [node, ...elements(node.slice(2) as DocumentTreeNode[])]));
}

/** The Markdown's headings, table cells and code blocks, as their plain text. */
function markdownParts(markdown: string) {
  const code: string[] = [];
  const prose = markdown.replace(/^```[a-z]*\n([\s\S]*?)\n```$/gm, (_match, block: string) => {
    code.push(block);
    return "";
  });
  const plain = (text: string) => text.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[`*]/g, "").trim();
  const lines = prose.split("\n");
  return {
    headings: lines.filter((line) => /^#{2,3} /.test(line)).map((line) => plain(line.replace(/^#+ /, ""))),
    cells: lines.filter((line) => line.startsWith("|") && !/^[|\s-]+$/.test(line)).flatMap((line) => line.slice(1, -1).split("|").map(plain)),
    code,
  };
}

describe("docs pages", () => {
  it("are committed as `pnpm format:build` writes them", () => {
    for (const [path, text] of Object.entries(files)) expect(read(path), `run pnpm format:build: ${path} is out of date`).toBe(text);
  });

  it.each(IDS)("%s: the page and its Markdown have the same headings, tables and code", (id) => {
    const page = pageOf(id);
    const markdown = markdownParts(markdownOf(id));
    const all = elements(page.tree.nodes);
    expect(page.headings.map((heading) => heading.text)).toEqual(markdown.headings);
    expect(all.filter(([tag]) => tag === "th" || tag === "td").map((cell) => textOf(cell).trim())).toEqual(markdown.cells);
    expect(all.filter(([tag]) => tag === "pre").map(([, props]) => String(props.code).trimEnd())).toEqual(markdown.code);
    expect(markdown.code.length).toBeGreaterThan(3);
  });

  it.each(IDS)("%s: one title, no skipped heading level, no sentence over 25 words outside code and tables", (id) => {
    const page = pageOf(id);
    const markdown = markdownOf(id).replace(/^```[\s\S]*?^```$/gm, "");
    expect(markdown.split("\n").filter((line) => /^# /.test(line))).toEqual([`# ${page.title}`]);
    let level = 1;
    for (const heading of page.headings) {
      expect(heading.level, heading.text).toBeLessThanOrEqual(level + 1);
      level = heading.level;
    }
    const blocks = elements(page.tree.nodes)
      .filter(([tag]) => ["p", "li", "h2", "h3"].includes(tag))
      .map((node) => textOf(node));
    const long = [page.title, page.description, ...blocks]
      .flatMap((block) => block.split(/(?<=[.!?])\s+/))
      .filter((sentence) => sentence.split(/\s+/).filter(Boolean).length > 25);
    expect(long).toEqual([]);
  });

  it("state the code's limits", () => {
    expect(COURSE_CHECK_MAX_BYTES).toBe(COURSE_FILE_LIMITS.packageBytes);
    const limits = markdownOf("api").split("## Limits")[1]!.split("## Errors")[0]!;
    const days = `${API_KEY_EXPIRY_DAYS.slice(0, -1).join(", ")} or ${API_KEY_EXPIRY_DAYS.at(-1)}`;
    for (const row of [
      `list, import and replace | ${apiCalls} |`,
      `one connection, check | ${checkCalls} |`,
      `Calls per key | ${API_KEY_CALLS_PER_HOUR},`,
      `Size of a course sent | ${COURSE_LIMIT_WORDS.package} |`,
      "Courses in one page of the list | 100 |",
      `Key lifetime | ${days} days, ${API_KEY_EXPIRY_DEFAULT_DAYS} by default |`,
      `per author | ${API_KEY_MAX_ACTIVE} |`,
      "within the last 24 hours",
    ]) expect(limits).toContain(row);
    expect(markdownOf("index")).toContain(`${days} days`);
    expect(markdownOf("index")).toContain(`You can have ${API_KEY_MAX_ACTIVE} keys`);
  });

  it("call only this site's real API paths", () => {
    const known = [COURSE_LIST_API_PATH, COURSE_IMPORT_API_PATH, COURSE_REPLACE_API_PATH, COURSE_FORMAT_CHECK_PATH];
    for (const id of IDS) {
      for (const [path] of markdownOf(id).matchAll(/\/api\/[a-z0-9/-]*[a-z0-9]/g)) expect(known, path).toContain(path);
    }
  });

  it("name every code the key calls can return", () => {
    const codes = [
      "VALIDATION_FAILED", "COURSE_FILE_INVALID", "API_KEY_INVALID", "FORBIDDEN", "COURSE_NOT_FOUND", "CATEGORY_NOT_FOUND",
      "VERSION_CONFLICT", "COURSE_NOT_DRAFT", "COURSE_HAS_LEARNERS", "PAYLOAD_TOO_LARGE", "UNSUPPORTED_MEDIA_TYPE",
      "RATE_LIMITED", "INTERNAL", "UNAVAILABLE",
    ];
    for (const code of codes) expect(markdownOf("api"), code).toContain(`| \`${code}\` |`);
  });

  it("take the site's address everywhere the placeholder stands", () => {
    for (const id of IDS) {
      const filled = fillSiteUrl({ value: { page: pageOf(id), markdown: markdownOf(id) }, siteUrl: "https://staging.example.test/" });
      expect(JSON.stringify(filled)).not.toContain("site.invalid");
      expect(JSON.stringify(filled)).not.toContain("staging.example.test//");
      // Highlighted code holds its text in many tokens: none may split the placeholder.
      const lines = elements(filled.page.tree.nodes).filter(([, props]) => String(props.class ?? "").startsWith("line"));
      for (const line of lines) expect(textOf(line)).not.toContain("site.invalid");
      expect(JSON.stringify(pageOf(id))).toContain(DOCS_SITE_PLACEHOLDER);
    }
  });

  it("link only to headings the other page has", () => {
    for (const id of IDS) {
      for (const [, props] of elements(pageOf(id).tree.nodes).filter(([tag]) => tag === "a")) {
        const href = String(props.href);
        const target = IDS.find((other) => href.startsWith(`${DOCS_SITE_PLACEHOLDER}${DOCS_PAGES[other].path}#`));
        if (target) expect(pageOf(target).headings.map((heading) => `#${heading.id}`)).toContain(href.slice(href.indexOf("#")));
      }
    }
  });

  it("are named in llms.txt", () => {
    const llms = read("public/llms.txt");
    expect(llms).toContain("# Docs");
    for (const id of IDS) expect(llms).toContain(`(${productionSiteUrl()}${DOCS_PAGES[id].markdownPath})`);
  });
});
