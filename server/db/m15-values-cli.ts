// Writes migration 0013's values (decision 0046, docs/markdown-lessons.md). Production deploys the same commit as
// staging, so one run writes the values of every environment the commit will reach; the guard of each database only
// looks at its own lesson ids.
//   pnpm db:m15-values staging production             reads each environment's lessons with wrangler (--remote)
//   pnpm db:m15-values --input <lessons.json> ...      reads `wrangler d1 execute --json` output saved to files
// Run it, commit, and merge just before the deploy. A lesson saved after the run changes its version: that
// environment's guard then stops its deploy (nothing is changed), and the script is run again.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { buildLessonValues, withValues } from "./m15-values.ts";
import type { LessonRow, LessonValues } from "./m15-values.ts";

const MIGRATION = new URL("./migrations/sqlite/0013_markdown_documents.sql", import.meta.url);
const QUERY = "SELECT id, course_id, title, type, version, document_body FROM lessons";
const ENVIRONMENTS = ["staging", "production"];
const USAGE = "Usage: pnpm db:m15-values <staging|production>..., or pnpm db:m15-values --input <lessons.json>...";

function parseRows(output: string) {
  const parsed = JSON.parse(output) as { results: LessonRow[] }[] | { results: LessonRow[] };
  return (Array.isArray(parsed) ? parsed[0]?.results : parsed.results) ?? [];
}

function readSources(args: string[]) {
  if (args[0] === "--input" && args.length > 1) return args.slice(1).map((file) => ({ name: file, rows: parseRows(readFileSync(file, "utf8")) }));
  if (args.length > 0 && args.every((name) => ENVIRONMENTS.includes(name))) {
    return args.map((name) => {
      const output = execFileSync("pnpm", ["exec", "wrangler", "d1", "execute", "DB", "--remote", "--env", name, "--json", "--command", QUERY], {
        encoding: "utf8",
        maxBuffer: 256 * 1024 * 1024,
        stdio: ["ignore", "pipe", "inherit"],
      });
      return { name, rows: parseRows(output) };
    });
  }
  console.error(USAGE);
  process.exit(1);
}

try {
  const all: LessonValues[] = [];
  const seen = new Set<string>();
  for (const source of readSources(process.argv.slice(2))) {
    const values = await buildLessonValues(source.rows);
    for (const row of values) {
      if (seen.has(row.id)) throw new Error(`Lesson ${row.id} is in more than one environment.`);
      seen.add(row.id);
    }
    all.push(...values);
    console.log(`${source.name}: ${values.length} lessons, ${values.filter((row) => row.markdown !== null).length} documents.`);
  }
  writeFileSync(MIGRATION, withValues({ migration: readFileSync(MIGRATION, "utf8"), values: all }));
  console.log(`Wrote the values into ${MIGRATION.pathname}.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
