// The public lesson format files (M18, decision 0052), made from the block catalog and the front matter schema, so
// what agents read can't drift from what the server checks. `pnpm format:build` writes them (scripts/lesson-format-
// build.ts); test/unit/lesson-format-files.test.ts fails when a committed copy differs from a fresh build. Pure: takes
// the catalog and the site address, returns each file's path and text.
import { toJsonSchema } from "@valibot/to-json-schema";
import type * as v from "valibot";
import { CODE_LANGUAGES, DOCUMENT_MAX_LENGTH, IMAGE_ALT_PLACEHOLDER } from "#shared/documents";
import type { BlockElement, BlockProp, DocumentBlock } from "#shared/documents/blocks";
import { TABLE_COLORS } from "#shared/documents/table-look";
import {
  LESSON_FORMAT,
  LESSON_FORMAT_CHECK_MAX_BYTES,
  LESSON_FORMAT_CHECK_MAX_PROBLEMS,
  LESSON_FORMAT_CHECK_PATH,
  LESSON_PROBLEM_CODES,
  LESSON_PROBLEM_FIXES,
  lessonFrontMatterSchema,
  writeLessonFile,
} from "#shared/documents/lesson-file";
import { DOCS_PAGES } from "#shared/docs-pages/pages";
import { courseApiLlmsSection } from "./course-api-files.ts";
import { courseLlmsSection, courseSkillSection } from "./course-format-files.ts";

/** The day lesson/v1 began: every block in the catalog then is listed as added on it. */
export const LESSON_FORMAT_V1_DATE = "2026-12-18";

/** Where each file is written, from the repository root. Served from public/ at the same path without `public`. */
export const LESSON_FORMAT_FILES = {
  manifest: "public/lesson-format/v1.json",
  frontMatterSchema: "public/lesson-format/front-matter.schema.json",
  example: "public/lesson-format/example.md",
  skill: "public/lesson-format/SKILL.md",
  llms: "public/llms.txt",
} as const;

/** The check endpoint's limits, as the route and the rate limiter apply them. */
interface CheckLimits {
  requestBytes: number;
  callsPerMinutePerIp: number;
  maxProblems: number;
}

function checkLimits(callsPerMinutePerIp: number): CheckLimits {
  return { requestBytes: LESSON_FORMAT_CHECK_MAX_BYTES, callsPerMinutePerIp, maxProblems: LESSON_FORMAT_CHECK_MAX_PROBLEMS };
}

/** A stand-in upload path for the example (any lesson upload's shape passes the public check). */
const EXAMPLE_IMAGE = "/files/lesson-images/00000000-0000-0000-0000-000000000000/00000000-0000-0000-0000-000000000000.png";

type AnySchema = v.GenericSchema & { type: string; pipe?: readonly PipeItem[] };

interface PropSpec {
  type?: string;
  values?: readonly unknown[];
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  integer?: boolean;
  minimum?: number;
  maximum?: number;
  items?: PropSpec;
  /** Checks that aren't a simple type, length or pattern, in words. */
  rules?: string[];
}

interface PipeItem {
  kind: string;
  type: string;
  requirement?: unknown;
  message?: unknown;
}

interface AddRuleOptions {
  spec: PropSpec;
  rule: unknown;
}

function addRule(options: AddRuleOptions) {
  const { spec, rule } = options;
  if (typeof rule === "string" && !spec.rules?.includes(rule)) spec.rules = [...(spec.rules ?? []), rule];
}

interface ApplyActionOptions {
  spec: PropSpec;
  action: PipeItem;
}

function applyAction(options: ApplyActionOptions) {
  const { spec, action } = options;
  const { requirement } = action;
  if (action.kind !== "validation") return; // trim and other transformations change no rule
  if (action.type === "max_length" && typeof requirement === "number") spec.maxLength = requirement;
  else if (action.type === "min_length" && typeof requirement === "number") spec.minLength = requirement;
  else if (action.type === "regex" && requirement instanceof RegExp) spec.pattern = requirement.source;
  else if (action.type === "integer" || action.type === "safe_integer") spec.integer = true;
  else if (action.type === "min_value" && typeof requirement === "number") spec.minimum = requirement;
  else if (action.type === "max_value" && typeof requirement === "number") spec.maximum = requirement;
  else addRule({ spec, rule: action.message }); // check() and anything else: its message says the rule
}

interface DescribeSchemaOptions {
  schema: AnySchema;
  spec?: PropSpec;
}

/**
 * Reads what a catalog prop's Valibot schema states: type, allowed values, lengths, pattern, and custom checks as
 * their message. A pipe's first item is its base schema (itself possibly a pipe), then its actions.
 */
function describeSchema(options: DescribeSchemaOptions): PropSpec {
  const { schema, spec = {} } = options;
  if (schema.pipe) {
    describeSchema({ schema: schema.pipe[0] as unknown as AnySchema, spec });
    for (const action of schema.pipe.slice(1)) applyAction({ spec, action });
    return spec;
  }
  const fields = schema as unknown as { options?: readonly unknown[]; literal?: unknown; item?: AnySchema; message?: unknown };
  if (schema.type === "picklist") Object.assign(spec, { type: "string", values: fields.options });
  else if (schema.type === "literal") spec.values = [fields.literal];
  else if (schema.type === "array") Object.assign(spec, { type: "array", items: describeSchema({ schema: fields.item! }) });
  else if (schema.type === "custom") addRule({ spec, rule: fields.message });
  else spec.type = schema.type;
  return spec;
}

function describeProp(prop: BlockProp) {
  return { ...describeSchema({ schema: prop.schema as AnySchema }), ...(prop.label ? { label: prop.label } : {}) };
}

function describeElement(element: BlockElement) {
  return {
    tag: element.tag,
    ...(element.props ? { props: Object.fromEntries(Object.entries(element.props).map(([key, prop]) => [key, describeProp(prop)])) } : {}),
    ...(element.required ? { required: element.required } : {}),
    ...(element.children ? { children: element.children } : {}),
    ...(element.parents ? { parents: element.parents } : {}),
    ...(element.noChildren ? { noChildren: true } : {}),
    ...(element.noText ? { noText: true } : {}),
  };
}

function describeBlock(block: DocumentBlock) {
  return {
    id: block.id,
    label: block.label,
    kind: block.kind,
    added: block.added ?? LESSON_FORMAT_V1_DATE,
    ...(block.variantOf ? { variantOf: block.variantOf } : {}),
    ...(block.insert?.snippet ? { snippet: block.insert.snippet } : {}),
    ...(block.insert?.keywords ? { keywords: block.insert.keywords } : {}),
    elements: block.elements.map(describeElement),
  };
}

/**
 * The front matter as JSON Schema, from the one Valibot schema the parser uses. `trim` has no JSON Schema form (said
 * in $comment); any other action that can't be converted stops the build.
 */
function frontMatterJsonSchema() {
  const schema = toJsonSchema(lessonFrontMatterSchema, { errorMode: "throw", ignoreActions: ["trim"] });
  const slug = { ...(schema.properties?.slug as object), deprecated: true, description: SLUG_DEPRECATED };
  return {
    ...schema,
    properties: { ...schema.properties, slug },
    $comment: "Lengths count after spaces at the ends are trimmed. Values are on one line. The check endpoint is the authority.",
  };
}

/** The front matter slug since M20 (decision 0054): still valid in lesson/v1, never applied. */
const SLUG_DEPRECATED = "deprecated: ignored, the site makes the address";

type FieldName = keyof typeof lessonFrontMatterSchema.entries;

/** What a schema can't say about a field. Its limits come from the schema itself. */
const FIELD_NOTES: Partial<Record<FieldName, string>> = {
  slug: SLUG_DEPRECATED,
  description: "For search results. Empty: the start of the text is used.",
  minutes: "How long the lesson takes.",
  version: "The lesson version the file was exported from (Export .md writes it). Import saves with it; a stale file is refused (409).",
};

function frontMatterFields() {
  const schema = frontMatterJsonSchema() as { properties: Record<string, object>; required: string[] };
  return Object.entries(schema.properties).map(([name, rule]) => ({
    name,
    required: schema.required.includes(name),
    ...rule,
    ...(FIELD_NOTES[name as FieldName] ? { note: FIELD_NOTES[name as FieldName] } : {}),
  }));
}

function manifest(options: { blocks: readonly DocumentBlock[]; siteUrl: string; limits: CheckLimits }) {
  const { blocks, siteUrl, limits } = options;
  return {
    format: LESSON_FORMAT,
    version: LESSON_FORMAT,
    about: "A lesson is one Markdown (.md) file: a front matter block, then the body in Comark Markdown (Markdown plus ::component blocks). Only the blocks below are allowed.",
    versioning: "Inside lesson/v1 there are only additions: a new block, optional prop, optional front matter field, problem code or optional problem field. Anything that would make a passing file fail becomes lesson/v2.",
    check: {
      method: "POST",
      url: `${siteUrl}${LESSON_FORMAT_CHECK_PATH}`,
      request: "application/json { \"file\": \"<the whole file>\" }, or the file itself as text/markdown",
      response: `{ ok, format, lesson, problems: [{ code, element, detail?, line? }], moreProblems? } (at most ${limits.maxProblems} problems; moreProblems counts the rest)`,
      limits,
      account: "none; stores nothing",
    },
    frontMatter: {
      schema: `${siteUrl}/${LESSON_FORMAT_FILES.frontMatterSchema.replace(/^public\//, "")}`,
      rules: "Flat key: value lines between two --- lines at the top. Unknown fields, nesting, lists, anchors and tags are refused. A field left out keeps the lesson's current value on import.",
      fields: frontMatterFields(),
    },
    body: {
      maxLength: DOCUMENT_MAX_LENGTH,
      headings: "## to ####. # is stored as ##.",
      links: "https://, http://, mailto:, /courses/... paths on this site and #heading-slug anchors only.",
      images: `Only images uploaded to the lesson in the editor. A relative path like images/a.png gives IMAGE_NOT_UPLOADED. Every image needs a description (alt text) that isn't "${IMAGE_ALT_PLACEHOLDER}".`,
      codeLanguages: CODE_LANGUAGES,
      html: "Raw HTML is not rendered; it is shown as text.",
    },
    blocks: blocks.map(describeBlock),
    problems: LESSON_PROBLEM_CODES.map((code) => ({ code, fix: LESSON_PROBLEM_FIXES[code] })),
  };
}

/** A lesson that uses every block of the catalog and passes the check with no problems. */
function example(blocks: readonly DocumentBlock[]) {
  const parts = [
    "## Every block",
    "",
    "Text can be **bold**, *italic*, ~~struck out~~, `inline code` or a [link](https://example.com).\\",
    "A backslash at the end of a line breaks it. Links can also go to [another course](/courses/intro-sql) or a [heading](#every-block) on this page.",
    "",
  ];
  for (const block of blocks) {
    if (!block.insert?.snippet) continue;
    parts.push(`**${block.label}** (\`${block.id}\`):`, "", block.insert.snippet.trimEnd(), "");
  }
  parts.push(
    "**Image** (`image`): upload the image in the editor; this path is a stand-in.",
    "",
    `![A short description of what the image shows](${EXAMPLE_IMAGE})`,
    "",
  );
  return writeLessonFile({
    frontMatter: { title: "Every block of lesson/v1", description: "An example lesson file that uses every block.", minutes: 5 },
    body: parts.join("\n"),
  });
}

/** The rules of a lesson's body, for every page that teaches the format. */
export function lessonRules() {
  return `- Headings \`##\` to \`####\`. Raw HTML is shown as text, never rendered.
- Links: \`https://\`, \`http://\`, \`mailto:\`, \`/courses/...\` or \`#heading-slug\` only.
- Code blocks need a language from the manifest's list (\`text\` for plain code); \`mermaid\` draws a diagram.
- Every image needs a real description: \`![What the image shows](...)\`. To show it smaller, add its width in percent of
  the text, 20 to 100, right after it: \`![What the image shows](...){width="60"}\`.
- In a table cell, \`<br>\` starts a new line. To set a table's look, write it between \`::table{...}\` and \`::\`. All props
  are optional: \`widths="120,200"\` (pixels, one per column), \`layout="full"\` or \`"fit"\`, \`borders="all"\`, \`"rows"\` or
  \`"none"\`, \`fills="2.1:blue"\` (row.column:color, the header is row 1), \`dropdowns="2:To do=gray,Done=green"\` (the cells of
  column 2 hold one of these labels). Colors: ${TABLE_COLORS.join(", ")}. Every row and column
  named must be in the table: change these props when you add or remove one. Leave \`widths\` out with \`layout="fit"\`.
- At most ${DOCUMENT_MAX_LENGTH.toLocaleString("en-US")} characters of body.`;
}

export function problemList() {
  return LESSON_PROBLEM_CODES.map((code) => `- \`${code}\`: ${LESSON_PROBLEM_FIXES[code]}`).join("\n");
}

export function blockList(blocks: readonly DocumentBlock[]) {
  return blocks
    .filter((block) => block.kind === "component" || block.insert)
    .map((block) => `- ${block.label} (\`${block.id}\`)${block.insert?.snippet ? `: \`${block.insert.snippet.split("\n")[0]}\`` : ""}`)
    .join("\n");
}

function skill(options: { blocks: readonly DocumentBlock[]; siteUrl: string; limits: CheckLimits; courseCallsPerMinutePerIp: number }) {
  const { blocks, siteUrl, limits, courseCallsPerMinutePerIp } = options;
  const url = (path: string) => `${siteUrl}/${path.replace(/^public\//, "")}`;
  return `---
name: lesson-file
description: Write, check and fix lesson files (format ${LESSON_FORMAT}) for ${siteUrl}. Use when asked to write or edit a lesson for this site as a .md file.
---

# Lesson files (${LESSON_FORMAT})

A lesson is one \`.md\` file: front matter, then the body in Comark Markdown. The author imports it in the lesson
editor (Import .md) and presses Save. You can't save it yourself: there is no write API for agents.

## Steps

1. Read the manifest: ${url(LESSON_FORMAT_FILES.manifest)} (blocks, props, front matter fields, problem codes). An
   example that uses every block: ${url(LESSON_FORMAT_FILES.example)}.
2. Write the file. Start with:

   \`\`\`markdown
   ---
   format: ${LESSON_FORMAT}
   title: "Your lesson title"
   ---

   ## First section
   \`\`\`

   To change an existing lesson, start from the file the author exported (Export .md) and keep its \`version\` line,
   so a stale copy can't overwrite newer work.
3. Check it, and repeat until \`ok\` is true:

   \`\`\`bash
   curl -sS -X POST ${siteUrl}${LESSON_FORMAT_CHECK_PATH} -H 'content-type: text/markdown' --data-binary @my-lesson.md
   \`\`\`

   The answer is \`{ "ok": false, "problems": [{ "code": "IMAGE_ALT_MISSING", "element": "img" }] }\` and so on. Fix
   every problem using the list below, then check again. The check needs no account, stores nothing and allows
   ${limits.callsPerMinutePerIp} calls a minute: fix all problems of one answer before checking again.
4. Give the file to the author to import. Images: tell the author which images to upload in the editor; a file can't
   carry them (a path like \`images/a.png\` gives \`IMAGE_NOT_UPLOADED\`). A course file can: see Whole courses.

## Rules

- Front matter: flat \`key: value\` lines only: \`format\` and \`title\` required; \`description\`, \`minutes\`,
  \`version\` optional. \`slug\` is deprecated: ignored, the site makes the address (leave it out). Any other field is
  refused. Quote values that contain \`: \`.
${lessonRules()}

## Blocks

${blockList(blocks)}

## Problem codes

${problemList()}

${courseSkillSection({ siteUrl, callsPerMinutePerIp: courseCallsPerMinutePerIp })}`;
}

/** The docs pages' Markdown versions (decision 0074). */
function docsLlmsSection(siteUrl: string) {
  return `# Docs

> How a person or an AI uses this site with an API key, in plain Markdown.

- [Quick start](${siteUrl}${DOCS_PAGES.index.markdownPath}): make a key, import a small course, publish it
- [Automation](${siteUrl}${DOCS_PAGES.automation.markdownPath}): keep a course up to date from a file in a repository, with GitHub Actions
- [API reference](${siteUrl}${DOCS_PAGES.api.markdownPath}): the calls, permissions, limits, every error code, JavaScript and Python examples
- [AI agents](${siteUrl}${DOCS_PAGES["ai-agents"].markdownPath}): which file an agent follows, the Allow way and the key way
`;
}

function llms(options: { siteUrl: string; limits: CheckLimits; courseCallsPerMinutePerIp: number; apiCallsPerMinutePerIp: number }) {
  const { siteUrl, limits, courseCallsPerMinutePerIp, apiCallsPerMinutePerIp } = options;
  const url = (path: string) => `${siteUrl}/${path.replace(/^public\//, "")}`;
  return `# Lesson file format (${LESSON_FORMAT})

> Lessons on this site can be written as one Markdown file: front matter (format: ${LESSON_FORMAT}, title, ...) and a body in Comark Markdown with a fixed set of blocks. Anyone can check a file at ${siteUrl}${LESSON_FORMAT_CHECK_PATH} (no account, ${limits.callsPerMinutePerIp} calls a minute); the author imports it in the lesson editor.

## Format

- [Manifest](${url(LESSON_FORMAT_FILES.manifest)}): every block with its Markdown snippet and props, the front matter fields, the problem codes and how to fix each
- [Front matter JSON Schema](${url(LESSON_FORMAT_FILES.frontMatterSchema)}). \`slug\`: ${SLUG_DEPRECATED}.
- [Example lesson](${url(LESSON_FORMAT_FILES.example)}): uses every block and passes the check
- [Agent skill](${url(LESSON_FORMAT_FILES.skill)}): how to write, check and fix a lesson file

## Check a file

- POST ${siteUrl}${LESSON_FORMAT_CHECK_PATH} with the file as \`text/markdown\`, or JSON \`{ "file": "..." }\`. The answer lists problems as \`{ code, element, detail?, line? }\`; \`ok\` is true when there are none.

${courseLlmsSection({ siteUrl, callsPerMinutePerIp: courseCallsPerMinutePerIp })}
${courseApiLlmsSection({ siteUrl, checkCallsPerMinutePerIp: courseCallsPerMinutePerIp, apiCallsPerMinutePerIp })}
${docsLlmsSection(siteUrl)}`;
}

export interface BuildLessonFormatFilesOptions {
  /** The block catalog (DOCUMENT_BLOCKS). A test passes a smaller one to prove the files follow it. */
  blocks: readonly DocumentBlock[];
  /** The production site address, without a trailing slash. */
  siteUrl: string;
  /** Calls a minute per IP that production's RATE_LIMIT_FORMAT allows (wrangler.jsonc). */
  callsPerMinutePerIp: number;
  /** Calls a minute per IP that production's RATE_LIMIT_COURSE_FORMAT allows: SKILL.md and llms.txt cover courses too. */
  courseCallsPerMinutePerIp: number;
  /** Calls a minute per IP that production's RATE_LIMIT_API allows: llms.txt names the course import API (M22). */
  apiCallsPerMinutePerIp: number;
}

/** Every public lesson format file, by path from the repository root. */
export function buildLessonFormatFiles(options: BuildLessonFormatFilesOptions): Record<string, string> {
  const { blocks, siteUrl, callsPerMinutePerIp, courseCallsPerMinutePerIp, apiCallsPerMinutePerIp } = options;
  const limits = checkLimits(callsPerMinutePerIp);
  return {
    [LESSON_FORMAT_FILES.manifest]: `${JSON.stringify(manifest({ blocks, siteUrl, limits }), null, 2)}\n`,
    [LESSON_FORMAT_FILES.frontMatterSchema]: `${JSON.stringify(frontMatterJsonSchema(), null, 2)}\n`,
    [LESSON_FORMAT_FILES.example]: example(blocks),
    [LESSON_FORMAT_FILES.skill]: skill({ blocks, siteUrl, limits, courseCallsPerMinutePerIp }),
    [LESSON_FORMAT_FILES.llms]: llms({ siteUrl, limits, courseCallsPerMinutePerIp, apiCallsPerMinutePerIp }),
  };
}
