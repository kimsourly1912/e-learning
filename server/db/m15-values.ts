import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { SLUG_MAX, slugFromTitle } from "#shared/courses";
import { checkMarkdown } from "#server/features/courses/markdown.rules";
import { documentJsonProblems, documentJsonToMarkdown } from "#server/features/courses/tiptap-markdown.rules";

// Migration 0013's values (decision 0046): one row per lesson with its slug, and for a document lesson the Markdown
// converted from its stored editor JSON and the version it was built from. Written into the migration as literal
// INSERTs between the markers, because a migration can't run JavaScript. Run by `pnpm db:m15-values <environment>`.

export const VALUES_BEGIN = "-- m15-values:begin";
export const VALUES_END = "-- m15-values:end";
const BREAKPOINT = "--> statement-breakpoint";
/** D1 refuses a statement over 100 KB; stop before it with a clear message. */
const MAX_STATEMENT_BYTES = 100_000;

/** A lesson as `SELECT id, course_id, title, type, version, document_body FROM lessons` returns it. */
export interface LessonRow {
  id: string;
  course_id: string;
  title: string;
  type: string;
  version: number;
  document_body: string | null;
}

export interface LessonValues {
  id: string;
  version: number;
  slug: string;
  markdown: string | null;
}

function parseJson(row: LessonRow) {
  if (row.document_body === null) return null;
  try {
    return JSON.parse(row.document_body) as unknown;
  } catch {
    throw new Error(`Lesson ${row.id} ("${row.title}"): document_body is not JSON.`);
  }
}

/**
 * A slug from the title that isn't in `taken`: "intro", then "intro-2", "intro-3"; "lesson" for a title with no Latin
 * letters or digits. Frozen with migration 0013, which ran with it (slugs were unique per course until decision 0054).
 */
function uniqueSlugFromTitle(options: { title: string; taken: ReadonlySet<string> }) {
  const { title, taken } = options;
  const base = slugFromTitle(title) || "lesson";
  if (!taken.has(base)) return base;
  for (let number = 2; ; number += 1) {
    const suffix = `-${number}`;
    const candidate = `${base.slice(0, SLUG_MAX - suffix.length).replace(/-+$/g, "")}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/**
 * The values for every lesson. Slugs come from the title, unique per course, given in creation order (ids are
 * UUIDv7) so the result is the same on every run. A converted document the Markdown rules would refuse stops the
 * script with every problem listed: an author fixes the lesson before the deploy, nothing is dropped silently.
 */
export async function buildLessonValues(rows: LessonRow[]) {
  const sorted = [...rows].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const taken = new Map<string, Set<string>>();
  const values: LessonValues[] = [];
  const problems: string[] = [];
  for (const row of sorted) {
    const courseSlugs = taken.get(row.course_id) ?? new Set<string>();
    taken.set(row.course_id, courseSlugs);
    const slug = uniqueSlugFromTitle({ title: row.title, taken: courseSlugs });
    courseSlugs.add(slug);
    let markdown: string | null = null;
    if (row.type === "document") {
      const document = parseJson(row);
      const label = `Lesson ${row.id} ("${row.title}")`;
      for (const problem of documentJsonProblems(document)) problems.push(`${label}: ${problem}`);
      const converted = await documentJsonToMarkdown(document);
      const checked = await checkMarkdown({ markdown: converted, lessonId: row.id });
      for (const problem of checked.problems) {
        problems.push(`${label}: ${problem.code} ${problem.element}${problem.detail ? ` ${problem.detail}` : ""}`);
      }
      markdown = checked.markdown;
    }
    values.push({ id: row.id, version: row.version, slug, markdown });
  }
  if (problems.length > 0) throw new Error(`${problems.length} problem(s) to fix before the migration:\n${problems.join("\n")}`);
  return values;
}

function sqlText(value: string | null) {
  return value === null ? "NULL" : `'${value.replaceAll("'", "''")}'`;
}

/** One INSERT per lesson, each its own statement (D1 caps one statement's size). */
export function valuesSql(values: LessonValues[]) {
  return values.map((row) => {
    const statement = `INSERT INTO \`_m15_lesson_values\` (\`id\`, \`version\`, \`slug\`, \`markdown\`) VALUES (${sqlText(row.id)}, ${row.version}, ${sqlText(row.slug)}, ${sqlText(row.markdown)});`;
    // The test helpers split migrations on this marker; a document holding it would be cut in two.
    if (statement.includes(BREAKPOINT)) throw new Error(`Lesson ${row.id}: its text holds "${BREAKPOINT}"; change that line first.`);
    if (new TextEncoder().encode(statement).length > MAX_STATEMENT_BYTES) {
      throw new Error(`Lesson ${row.id}: its values statement is over ${MAX_STATEMENT_BYTES} bytes, more than D1 runs.`);
    }
    return `${statement}\n${BREAKPOINT}`;
  });
}

/** The migration with the values block between the markers replaced. */
export function withValues(options: { migration: string; values: LessonValues[] }) {
  const { migration, values } = options;
  const begin = migration.indexOf(VALUES_BEGIN);
  const end = migration.indexOf(VALUES_END);
  if (begin < 0 || end < begin) throw new Error("The migration has no values markers.");
  const block = [VALUES_BEGIN, ...valuesSql(values)].join("\n");
  return `${migration.slice(0, begin)}${block}\n${migration.slice(end)}`;
}

/**
 * How to run the project's wrangler: Node itself with wrangler's own bin script. Not `pnpm exec`: on Windows pnpm is
 * `pnpm.cmd`, which `execFileSync` can't start without a shell (spawnSync ENOENT), and a shell would need the SQL
 * quoted for cmd.exe. Node and a .js file work the same everywhere, and the arguments are passed as they are.
 */
export function wranglerCommand(args: string[]) {
  const packageFile = createRequire(import.meta.url).resolve("wrangler/package.json");
  const { bin } = JSON.parse(readFileSync(packageFile, "utf8")) as { bin: { wrangler: string } };
  return { file: process.execPath, args: [join(dirname(packageFile), bin.wrangler), ...args] };
}
