import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import { COURSE_CHECK_MAX_BYTES } from "#server/features/lesson-format/lesson-format.rules";
import {
  API_KEY_CALLS_PER_HOUR,
  API_KEY_END_EMAIL_DAYS,
  API_KEY_EXPIRY_DAYS,
  API_KEY_EXPIRY_DEFAULT_DAYS,
  API_KEY_MAX_ACTIVE,
  COURSE_IMPORT_API_PATH,
  COURSE_LIST_API_PATH,
  COURSE_REPLACE_API_PATH,
} from "#shared/api-keys";
import { DEVICE_CODE_SECONDS, UPLOAD_TOKEN_SECONDS } from "#shared/device-grants";
import { fillSiteUrl } from "#shared/docs-pages/fill";
import { DOCS_PAGES, DOCS_SITE_PLACEHOLDER } from "#shared/docs-pages/pages";
import type { DocsPageId } from "#shared/docs-pages/pages";
import type { DocsPageTree } from "#shared/docs-pages/types";
import type { DocumentTreeNode } from "#shared/documents";
import { COURSE_FILE_LIMITS, COURSE_FORMAT_CHECK_PATH, COURSE_LIMIT_WORDS } from "#shared/documents/course-file";
import { buildDocsPages, DOCS_GENERATED_FOLDER } from "../../scripts/docs-pages.ts";
import { productionCallsPerMinute, productionSiteUrl } from "../../scripts/worker-config.ts";
import { KEY_CALL_CODES } from "./key-call-codes";

// The public docs pages (decision 0074): the committed files are fresh, the facts are the code's, and the page and its
// Markdown say the same.

const ROOT = resolve(import.meta.dirname, "../..");
const IDS = Object.keys(DOCS_PAGES) as DocsPageId[];
/** The fewest code blocks each page has, so a fence the parser misses can't pass as "both have none". */
const CODE_BLOCKS: Record<DocsPageId, number> = { "index": 4, "automation": 3, "api": 4, "ai-agents": 2 };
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
    expect(markdown.code.length).toBeGreaterThanOrEqual(CODE_BLOCKS[id]);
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
    for (const code of KEY_CALL_CODES) expect(markdownOf("api"), code).toContain(`| \`${code}\` |`);
  });

  it("say the key's days and how long the code and token last as the code has them", () => {
    expect(markdownOf("automation")).toContain(`${API_KEY_EXPIRY_DAYS.slice(0, -1).join(", ")} or ${API_KEY_EXPIRY_DAYS.at(-1)} days`);
    expect(markdownOf("ai-agents")).toContain(`The code lasts ${DEVICE_CODE_SECONDS / 60} minutes.`);
    expect(markdownOf("ai-agents")).toContain(`a token that lasts ${UPLOAD_TOKEN_SECONDS / 60} minutes.`);
  });

  it("say which keys get an email before they end, and when, as the code has them", () => {
    const emailed = API_KEY_EXPIRY_DAYS.filter((days) => days > API_KEY_END_EMAIL_DAYS).join(" or ");
    const notEmailed = API_KEY_EXPIRY_DAYS.filter((days) => days <= API_KEY_END_EMAIL_DAYS).join(" or ");
    expect(markdownOf("automation")).toContain(`**A ${emailed}-day key:** we email you ${API_KEY_END_EMAIL_DAYS} days before it ends.`);
    expect(markdownOf("automation")).toContain(`**A ${notEmailed}-day key:** you get no email.`);
    expect(markdownOf("index")).toContain(`We email you before a ${emailed}-day key ends.`);
  });

  it("give the message to paste in the same words as /course-format", () => {
    const message = "Make a course about <your topic>. Follow ";
    expect(markdownOf("ai-agents")).toContain(`${message}${DOCS_SITE_PLACEHOLDER}/ai.md`);
    expect(read("app/features/course-format/components/CourseFormatPage.vue")).toContain(`${message}\${siteUrl}/ai.md`);
  });

  it("give a GitHub Actions workflow that can only read the repository and hands the key to one step", () => {
    const text = /^```yaml\n(name:[\s\S]*?)\n```$/m.exec(markdownOf("automation"))![1]!;
    const workflow = parseYaml(text) as {
      on: { push: { branches: string[]; paths: string[] } } & Record<string, unknown>;
      permissions: Record<string, string>;
      concurrency: { "group": string; "cancel-in-progress"?: boolean };
      jobs: Record<string, { permissions?: unknown; steps: { uses?: string; run?: string; env?: Record<string, string> }[] }>;
    };
    expect(Object.keys(workflow.on)).toEqual(["push", "workflow_dispatch"]);
    expect(workflow.on.push).toEqual({ branches: ["main"], paths: ["my-course.json", "update-course.mjs"] });
    expect(workflow.permissions).toEqual({ contents: "read" });
    expect(workflow.concurrency["cancel-in-progress"]).toBeUndefined();
    const jobs = Object.values(workflow.jobs);
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.permissions).toBeUndefined();
    const major = /actions\/checkout@[0-9a-f]{40} # v(\d+)\./.exec(read(".github/workflows/ci.yml"))![1];
    const [checkout, send, ...rest] = jobs[0]!.steps;
    expect(rest).toEqual([]);
    expect(checkout).toEqual({ uses: `actions/checkout@v${major}` });
    expect(send!.env).toEqual({ ELEARNING_API_KEY: "${{ secrets.ELEARNING_API_KEY }}" });
    expect(send!.run).toBe("node update-course.mjs my-course.json");
    expect(text.match(/secrets\./g)).toHaveLength(1);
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
