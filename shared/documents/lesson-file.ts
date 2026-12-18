import * as v from "valibot";
import type { Pair } from "yaml";
import { expectedVersionSchema, lessonTitleSchema } from "#shared/courses";
import { DOCUMENT_PROBLEM_CODES, lessonDescriptionSchema } from "#shared/documents";

// The public lesson file format, lesson/v1 (M18, decision 0052): one `.md` file holding a short front matter block
// and the lesson body in the same Comark Markdown every save stores. This module splits and checks the front matter;
// the body is checked by the server's allowlist (server/features/courses/markdown.rules.ts), never here. The editor's
// Import .md and the public check endpoint both read files with parseLessonFile, and Export .md writes them with
// writeLessonFile, so there is one reader and one writer. The YAML reader is imported on first parse only: contracts and
// mappers import this module for its constants and writer, and must not load it.
//
// Versioning: inside v1 only additions (a block, an optional prop or field, a problem code, an optional problem field).
// Anything that would make a passing file fail is lesson/v2.

export const LESSON_FORMAT = "lesson/v1";

/** The public check (anyone, no account, rate limited): POST a lesson file, get its problems. Stores nothing. */
export const LESSON_FORMAT_CHECK_PATH = "/api/lesson-format/v1/check";

/** Largest request the public check reads: a 100,000-character body (up to 4 bytes each in UTF-8 is more) fits easily. */
export const LESSON_FORMAT_CHECK_MAX_BYTES = 256 * 1024;

/** Most problems one check answer lists; `moreProblems` counts the rest. Keeps a broken file's answer small. */
export const LESSON_FORMAT_CHECK_MAX_PROBLEMS = 50;

/**
 * Front matter limits, checked before the YAML is read: six short fields fit many times over. The YAML reader's
 * duplicate-key check grows with the square of the key count, so without them 20,000 keys cost seconds of CPU.
 */
export const FRONT_MATTER_MAX_LINES = 30;
export const FRONT_MATTER_MAX_LENGTH = 4000;

/** Longest lesson, in minutes (the 24 hours of durationSecondsSchema). */
export const LESSON_MINUTES_MAX = 1440;

/** Whole minutes for a file: at least 1, so a lesson under 30 seconds still writes a valid file. */
export function minutesFromSeconds(seconds: number) {
  return Math.min(LESSON_MINUTES_MAX, Math.max(1, Math.round(seconds / 60)));
}

/**
 * The lesson length to save for a file's `minutes`. A file stores whole minutes and a lesson may have seconds
 * (90 s exports as 2), so unchanged minutes keep the lesson's own seconds; changed minutes become `minutes * 60`.
 */
export function secondsFromMinutes(options: { minutes: number; currentSeconds: number }) {
  const { minutes, currentSeconds } = options;
  return minutesFromSeconds(currentSeconds) === minutes ? currentSeconds : minutes * 60;
}

/**
 * The front matter, field by field. Strict: an unknown key is refused (owner's decision, M18). A field left out keeps
 * the lesson's current value when the file is imported; `description: ""` clears the description.
 */
export const lessonFrontMatterSchema = v.strictObject({
  /** Always `lesson/v1`. */
  format: v.literal(LESSON_FORMAT),
  /** The lesson title, 1 to 120 characters. */
  title: lessonTitleSchema,
  /**
   * Deprecated: ignored, the site makes the address (decision 0054). Any one-line text passes, so files written before
   * M20 still pass (v1 only adds); an import never applies it and Export .md no longer writes it.
   */
  slug: v.optional(v.string()),
  /** The search snippet, up to 160 characters. Empty: the start of the text is used. */
  description: v.optional(lessonDescriptionSchema),
  /** How long the lesson takes, in whole minutes. */
  minutes: v.optional(v.pipe(v.number(), v.integer("Use whole minutes"), v.minValue(1), v.maxValue(LESSON_MINUTES_MAX))),
  /** The lesson version the file was exported from. An import saves with it, so a stale file gets 409. */
  version: v.optional(expectedVersionSchema),
});
export type LessonFrontMatter = v.InferOutput<typeof lessonFrontMatterSchema>;

const FIELDS = lessonFrontMatterSchema.entries;
type FieldName = keyof typeof FIELDS;
const NUMBER_FIELDS: ReadonlySet<string> = new Set<FieldName>(["minutes", "version"]);
/** Required fields other than `format`, which has its own codes. */
const REQUIRED_FIELDS: readonly FieldName[] = ["title"];

/** Problems with the file itself, on top of the body's DOCUMENT_PROBLEM_CODES. */
export const LESSON_FILE_PROBLEM_CODES = [
  /** No front matter at the top of the file, or no `format` field in it. */
  "FORMAT_MISSING",
  /** `format` is not `lesson/v1`. */
  "FORMAT_UNSUPPORTED",
  /** The front matter can't be read as flat `key: value` lines (YAML error, nesting, lists, anchors, tags, a key twice). */
  "FRONT_MATTER_INVALID",
  /** A field that isn't in the format (`author:`, `tags:`, a typo like `titel:`). */
  "FIELD_NOT_ALLOWED",
  /** A required field is missing. */
  "FIELD_MISSING",
  /** A field's value breaks its rule. */
  "FIELD_INVALID",
] as const;
export type LessonFileProblemCode = (typeof LESSON_FILE_PROBLEM_CODES)[number];

export const LESSON_PROBLEM_CODES = [...DOCUMENT_PROBLEM_CODES, ...LESSON_FILE_PROBLEM_CODES] as const;

export type LessonProblemCode = (typeof LESSON_PROBLEM_CODES)[number];

/**
 * How to fix each problem, one sentence an author or an AI agent can act on. Published in the manifest, llms.txt and
 * SKILL.md (scripts/lesson-format-files.ts). A Record, so a new code can't ship without its fix.
 */
export const LESSON_PROBLEM_FIXES: Record<LessonProblemCode, string> = {
  ELEMENT_NOT_ALLOWED: "Use only the blocks in the manifest, each where it may go (a tabs-item only inside tabs, a code block only in a code-group); raw HTML is shown as text.",
  HEADING_LEVEL_NOT_ALLOWED: "Use ## to #### for headings; # is stored as ##.",
  ATTRIBUTE_NOT_ALLOWED: "Remove the attribute: each block takes only the props the manifest lists (no class, style, id or :binding).",
  ATTRIBUTE_INVALID: "Give the prop a value that fits its rule in the manifest (detail names the prop and the value).",
  ATTRIBUTE_MISSING: "Add the required prop that detail names (a tab's label, a video's provider and id).",
  LINK_NOT_ALLOWED: "Link only to https://, http://, mailto:, a /courses/ path on this site or a #heading-slug on the page.",
  IMAGE_NOT_ALLOWED: "Use only images uploaded to this lesson in the editor (/files/lesson-images/<lesson>/<file>).",
  IMAGE_NOT_UPLOADED: "Upload this image in the lesson editor, then insert it there; a lesson file can't carry image files.",
  IMAGE_ALT_MISSING: "Describe the image between the brackets: ![What the image shows](...).",
  IMAGE_ALT_PLACEHOLDER: "Replace \"Describe the image\" with a short description of what the image shows.",
  CODE_LANGUAGE_NOT_ALLOWED: "Use a code language from the manifest's list, or text for plain code.",
  FRONT_MATTER_IN_BODY: "Keep exactly one front matter block, at the very top of the file.",
  FORMAT_MISSING: "Start the file with front matter: a --- line, format: lesson/v1, title: ..., then a --- line.",
  FORMAT_UNSUPPORTED: "Set format: lesson/v1, the only format this site reads.",
  FRONT_MATTER_INVALID: "Write the front matter as flat key: value lines, one per line; quote a value that has \": \" in it.",
  FIELD_NOT_ALLOWED: "Remove the field: the front matter takes only format, title, description, minutes and version (a slug line is ignored).",
  FIELD_MISSING: "Add the field that detail names (title is required).",
  FIELD_INVALID: "Give the field that detail names a value that fits its rule in the manifest.",
};

/** The element name of a front matter problem. */
export const FRONT_MATTER_ELEMENT = "front-matter";

/**
 * One problem in a lesson file. `element` is the tag or component (or `front-matter`), `detail` the attribute, field or
 * value. `line` (1-based, in the whole file) is given for front matter problems; body problems don't carry one yet.
 */
export const lessonFileProblemSchema = v.object({
  code: v.picklist(LESSON_PROBLEM_CODES),
  element: v.string(),
  detail: v.optional(v.string()),
  line: v.optional(v.number()),
});
export type LessonFileProblem = v.InferOutput<typeof lessonFileProblemSchema>;

interface SplitFile {
  /** The YAML between the `---` lines, or null when the file doesn't start with a closed front matter block. */
  yaml: string | null;
  /** True when the file starts with `---` but no closing `---` line follows. */
  unclosed: boolean;
  body: string;
  /** The file line the body starts on (1-based). */
  bodyLine: number;
}

const DELIMITER = /^---[ \t]*$/;

/** Splits a front matter block off the top (after an optional BOM). Line endings must already be `\n`. */
function splitFrontMatter(text: string): SplitFile {
  const content = text.startsWith("\uFEFF") ? text.slice(1) : text;
  const lines = content.split("\n");
  if (!DELIMITER.test(lines[0] ?? "")) return { yaml: null, unclosed: false, body: content, bodyLine: 1 };
  const close = lines.findIndex((line, index) => index > 0 && DELIMITER.test(line));
  if (close === -1) return { yaml: null, unclosed: true, body: content, bodyLine: 1 };
  let bodyStart = close + 1;
  // The writer puts one blank line between the front matter and the body; it isn't part of the body.
  if (lines[bodyStart] === "" && bodyStart < lines.length - 1) bodyStart += 1;
  return { yaml: lines.slice(1, close).join("\n"), unclosed: false, body: lines.slice(bodyStart).join("\n"), bodyLine: bodyStart + 1 };
}

/**
 * True when Markdown starts with a lesson file's front matter (`---`, lines with a `format:` key, `---`). A lesson
 * body never does: stored, it would show as a divider and a heading. lesson.update and the preview refuse such a body
 * (FRONT_MATTER_IN_BODY), so a client that forgot to split the file can't save the YAML as text. Light: no YAML read.
 */
export function startsWithLessonFrontMatter(markdown: string) {
  const { yaml } = splitFrontMatter(markdown.replace(/\r\n?/g, "\n"));
  return yaml !== null && /^format[ \t]*:/m.test(yaml);
}

/** Shortens a value shown back in a problem. */
function shown(value: unknown) {
  const text = typeof value === "string" ? value : String(value);
  return text.length > 200 ? `${text.slice(0, 197)}...` : text;
}

const YAML_ERROR_DETAILS: Record<string, string> = {
  BLOCK_AS_IMPLICIT_KEY: "a value with \": \" in it needs quotes",
  DUPLICATE_KEY: "a key appears twice",
};

interface ReadFieldsOptions {
  reader: typeof import("yaml");
  yaml: string;
  /** The file line of the YAML's first line. */
  firstLine: number;
  problems: LessonFileProblem[];
}

/** Reads flat `key: value` pairs. Anything else is a FRONT_MATTER_INVALID problem; null when nothing could be read. */
function readFields(options: ReadFieldsOptions) {
  const { reader, yaml, firstLine, problems } = options;
  const { isAlias, isMap, isScalar, LineCounter, parseDocument } = reader;
  const counter = new LineCounter();
  // failsafe: every scalar stays a string (no `yes` to true, no `1.0` to 1); numbers are read below.
  const doc = parseDocument(yaml, { lineCounter: counter, schema: "failsafe", prettyErrors: false, uniqueKeys: true });
  const lineAt = (offset: number) => counter.linePos(offset).line + firstLine - 1;
  const invalid = (detail: string, offset: number) => {
    problems.push({ code: "FRONT_MATTER_INVALID", element: FRONT_MATTER_ELEMENT, detail, line: lineAt(offset) });
  };

  if (doc.errors.length > 0) {
    for (const error of doc.errors) invalid(YAML_ERROR_DETAILS[error.code] ?? "not valid YAML", error.pos[0]);
    return null;
  }
  if (doc.contents === null) return new Map<string, { value: unknown; line: number }>();
  if (!isMap(doc.contents)) {
    invalid("use one key: value per line", doc.contents.range[0]);
    return null;
  }

  const fields = new Map<string, { value: unknown; line: number }>();
  let readable = true;
  for (const pair of doc.contents.items as Pair<unknown, unknown>[]) {
    const keyOffset = isScalar(pair.key) ? (pair.key.range?.[0] ?? 0) : 0;
    const line = lineAt(keyOffset);
    if (!isScalar(pair.key) || typeof pair.key.value !== "string" || pair.key.anchor || pair.key.tag) {
      invalid("use one key: value per line", keyOffset);
      readable = false;
      continue;
    }
    const key = pair.key.value;
    const value = pair.value;
    if (value === null || (isScalar(value) && value.value === null)) {
      fields.set(key, { value: "", line });
      continue;
    }
    if (isAlias(value)) {
      invalid(`${key}: anchors and aliases aren't allowed`, keyOffset);
      readable = false;
      continue;
    }
    if (!isScalar(value)) {
      invalid(`${key}: use one value on the same line, no lists or nested keys`, keyOffset);
      readable = false;
      continue;
    }
    if (value.anchor || value.tag) {
      invalid(`${key}: ${value.anchor ? "anchors and aliases" : "tags"} aren't allowed`, keyOffset);
      readable = false;
      continue;
    }
    if (value.type === "BLOCK_LITERAL" || value.type === "BLOCK_FOLDED" || String(value.value).includes("\n")) {
      invalid(`${key}: keep the value on one line`, keyOffset);
      readable = false;
      continue;
    }
    fields.set(key, { value: value.value, line });
  }
  return readable ? fields : null;
}

/** A field's value as its schema expects it: minutes and version are written as numbers. */
function fieldValue(options: { key: string; value: unknown }) {
  const { key, value } = options;
  if (NUMBER_FIELDS.has(key) && typeof value === "string" && /^\d{1,9}$/.test(value)) return Number(value);
  return value;
}

export interface ParsedLessonFile {
  /** The front matter, when it has no problems. */
  frontMatter: LessonFrontMatter | null;
  /** The body, exactly as written after the front matter (and the blank line after it), line endings as `\n`. */
  body: string;
  /** The file line the body starts on (1-based). */
  bodyLine: number;
  /** Front matter problems, in file order. The body is checked by the server's allowlist, not here. */
  problems: LessonFileProblem[];
}

/**
 * Reads a lesson file: splits off the front matter and checks it field by field. Pure and light enough for the
 * browser (the YAML reader only, loaded here on first use; no Markdown parser).
 */
export async function parseLessonFile(options: { text: string }): Promise<ParsedLessonFile> {
  const { text } = options;
  const split = splitFrontMatter(text.replace(/\r\n?/g, "\n"));
  const problems: LessonFileProblem[] = [];
  const result = { body: split.body, bodyLine: split.bodyLine, problems };
  if (split.yaml === null) {
    problems.push(split.unclosed
      ? { code: "FRONT_MATTER_INVALID", element: FRONT_MATTER_ELEMENT, detail: "no closing --- line", line: 1 }
      : { code: "FORMAT_MISSING", element: FRONT_MATTER_ELEMENT, line: 1 });
    return { ...result, frontMatter: null };
  }

  if (split.yaml.length > FRONT_MATTER_MAX_LENGTH || split.yaml.split("\n").length > FRONT_MATTER_MAX_LINES) {
    const detail = `too long: at most ${FRONT_MATTER_MAX_LINES} lines and ${FRONT_MATTER_MAX_LENGTH.toLocaleString("en")} characters`;
    problems.push({ code: "FRONT_MATTER_INVALID", element: FRONT_MATTER_ELEMENT, detail, line: 1 });
    return { ...result, frontMatter: null };
  }

  const fields = readFields({ reader: await import("yaml"), yaml: split.yaml, firstLine: 2, problems });
  if (!fields) return { ...result, frontMatter: null };

  const format = fields.get("format");
  if (!format) problems.push({ code: "FORMAT_MISSING", element: FRONT_MATTER_ELEMENT, line: 1 });
  else if (format.value !== LESSON_FORMAT) {
    problems.push({ code: "FORMAT_UNSUPPORTED", element: FRONT_MATTER_ELEMENT, detail: shown(format.value), line: format.line });
  }

  const values: Record<string, unknown> = {};
  for (const [key, field] of fields) {
    if (key === "format") continue;
    if (!Object.hasOwn(FIELDS, key)) {
      problems.push({ code: "FIELD_NOT_ALLOWED", element: FRONT_MATTER_ELEMENT, detail: shown(key), line: field.line });
      continue;
    }
    const value = fieldValue({ key, value: field.value });
    const checked = v.safeParse(FIELDS[key as FieldName], value);
    if (checked.success) values[key] = checked.output;
    else problems.push({ code: "FIELD_INVALID", element: FRONT_MATTER_ELEMENT, detail: key, line: field.line });
  }
  for (const key of REQUIRED_FIELDS) {
    if (!fields.has(key)) problems.push({ code: "FIELD_MISSING", element: FRONT_MATTER_ELEMENT, detail: key, line: 1 });
  }
  if (problems.length > 0) return { ...result, frontMatter: null };

  // Every field passed on its own; the whole object goes through the one schema as the final check.
  const checked = v.safeParse(lessonFrontMatterSchema, { ...values, format: LESSON_FORMAT });
  if (!checked.success) {
    problems.push({ code: "FRONT_MATTER_INVALID", element: FRONT_MATTER_ELEMENT, line: 1 });
    return { ...result, frontMatter: null };
  }
  return { ...result, frontMatter: checked.output };
}

/** One front matter line. Text values are written as JSON strings, which YAML reads as double-quoted scalars. */
function fieldLine(options: { key: string; value: string | number }) {
  const { key, value } = options;
  return `${key}: ${typeof value === "number" || key === "format" ? value : JSON.stringify(value)}`;
}

/**
 * Writes a lesson file: the front matter in a fixed field order, a blank line, then the body as stored. Fields left
 * out (undefined) aren't written. parseLessonFile reads the result back to the same front matter and body.
 */
export function writeLessonFile(options: { frontMatter: Omit<LessonFrontMatter, "format" | "slug">; body: string }) {
  const { frontMatter, body } = options;
  const lines = ["---", fieldLine({ key: "format", value: LESSON_FORMAT })];
  for (const key of Object.keys(FIELDS) as FieldName[]) {
    // A slug is read and ignored, never written (decision 0054).
    if (key === "format" || key === "slug") continue;
    const value = frontMatter[key];
    if (value !== undefined) lines.push(fieldLine({ key, value }));
  }
  lines.push("---", "", body);
  return lines.join("\n");
}
