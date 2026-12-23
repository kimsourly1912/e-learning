import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Decision 0080: a deploy applies migrations while the old code is still live, so a migration that takes something away
// says why that code no longer uses it (server/db/AGENTS.md). Every migration up to 0025 is already applied.

const MIGRATIONS_DIR = resolve(import.meta.dirname, "../../server/db/migrations/sqlite");
const LAST_UNCHECKED = 25;

const SEE = "See server/db/AGENTS.md.";
const NEEDS_REASON = `needs a comment on the line before it: \`-- safe: <why the live code no longer uses it>\`. Drop or rename only after a deploy that stopped using it. ${SEE}`;
const NO_COURSES_REBUILD = `rebuilds \`courses\`, and on D1 that acts on every table that points at it. Remove the rebuild by hand and say so in a comment, as 0018_api_keys.sql does. ${SEE}`;

const NAME = "[`\"[]?(\\w+)[`\"\\]]?";
const REMOVALS = [
  { what: "DROP TABLE", pattern: new RegExp(`^DROP\\s+TABLE\\s+(?:IF\\s+EXISTS\\s+)?${NAME}`, "i") },
  { what: "DROP COLUMN", pattern: new RegExp(`^ALTER\\s+TABLE\\s+${NAME}\\s+DROP\\b`, "i") },
  { what: "RENAME", pattern: new RegExp(`^ALTER\\s+TABLE\\s+${NAME}\\s+RENAME\\b`, "i") },
  { what: "table rebuild", pattern: new RegExp("^CREATE\\s+TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?[`\"[]?__new_(\\w+)", "i") },
];

/** Each statement without its comments, and the comment lines right above it. */
function statementsOf(sql: string) {
  const statements: { text: string; above: string[] }[] = [];
  let above: string[] = [];
  let text = "";
  for (const line of sql.split(/\r?\n/)) {
    const code = line.replace(/--.*$/, "").trim();
    if (code === "") {
      // Only comments that touch the statement count: a blank line ends them.
      if (text === "") above = line.trim().startsWith("--") && !line.trim().startsWith("-->") ? [...above, line.trim()] : [];
      continue;
    }
    // Two statements on one line are two statements; the comment above belongs to the first.
    for (const piece of code.split(/(?<=;)/)) {
      text = `${text} ${piece}`.trim();
      if (!text.endsWith(";")) continue;
      statements.push({ text, above });
      text = "";
      above = [];
    }
  }
  if (text !== "") statements.push({ text, above });
  return statements;
}

interface FindMigrationProblemsOptions {
  file: string;
  sql: string;
}

export function findMigrationProblems(options: FindMigrationProblemsOptions) {
  const { file, sql } = options;
  const problems: string[] = [];
  /** Tables whose rebuild has its reason: the DROP and RENAME that finish it need no second one. */
  const rebuilt = new Set<string>();
  for (const { text, above } of statementsOf(sql)) {
    for (const { what, pattern } of REMOVALS) {
      const table = pattern.exec(text)?.[1]?.replace(/^__new_/, "");
      if (table === undefined) continue;
      const replacesCourses = what === "table rebuild" || what === "DROP TABLE" || /\bRENAME\s+TO\b/i.test(text);
      if ((table === "courses" && replacesCourses) || /\bRENAME\s+TO\s+[`"[]?courses\b/i.test(text)) {
        problems.push(`${file}: ${what} of ${table} ${NO_COURSES_REBUILD}`);
        continue;
      }
      const hasReason = above.some((line) => /^--\s*safe:\s*\S+\s+\S+/i.test(line));
      if (what === "table rebuild" && hasReason) rebuilt.add(table);
      if (!hasReason && !rebuilt.has(table)) problems.push(`${file}: ${what} of ${table} ${NEEDS_REASON}`);
    }
  }
  return problems;
}

describe("migrations", () => {
  const files = readdirSync(MIGRATIONS_DIR).filter((name) => name.endsWith(".sql"));

  it("say why the live code no longer uses what they take away", () => {
    expect(files.length).toBeGreaterThan(LAST_UNCHECKED);
    const checked = files.filter((name) => Number(name.slice(0, 4)) > LAST_UNCHECKED);
    expect(checked.flatMap((file) => findMigrationProblems({ file, sql: readFileSync(join(MIGRATIONS_DIR, file), "utf8") }))).toEqual([]);
  });

  it("the check itself catches violations", () => {
    const problemsOf = (sql: string) => findMigrationProblems({ file: "0026_x.sql", sql });
    const wrong = [
      "DROP TABLE `reports`;",
      "drop table if exists reports;",
      "ALTER TABLE `lessons` DROP COLUMN `slug`;",
      "ALTER TABLE lessons\n  DROP COLUMN slug;",
      "ALTER TABLE `lessons` RENAME COLUMN `a` TO `b`;",
      "ALTER TABLE `lessons` RENAME TO `parts`;",
      "CREATE TABLE `x` (`id` text);--> statement-breakpoint\nDROP TABLE `reports`;",
      "CREATE TABLE `x` (`id` text); DROP TABLE `reports`;",
      // A reason must be right above, and say something.
      "-- safe: nothing reads it since 0024.\n\nDROP TABLE `reports`;",
      "-- safe: nothing reads it since 0024.\nCREATE INDEX a ON b (c);--> statement-breakpoint\nDROP TABLE `reports`;",
      "-- safe:\nDROP TABLE `reports`;",
      "-- Not used any more.\nDROP TABLE `reports`;",
    ];
    for (const sql of wrong) {
      expect(problemsOf(sql), sql).toHaveLength(1);
      expect(problemsOf(sql)[0]).toMatch(/^0026_x\.sql: .*-- safe: .*server\/db\/AGENTS\.md/s);
    }
    const rebuild = "CREATE TABLE `__new_lessons` (`id` text);--> statement-breakpoint\nINSERT INTO `__new_lessons` SELECT `id` FROM `lessons`;--> statement-breakpoint\nDROP TABLE `lessons`;--> statement-breakpoint\nALTER TABLE `__new_lessons` RENAME TO `lessons`;";
    expect(problemsOf(rebuild)).toHaveLength(3);
    const right = [
      "-- safe: nothing reads it since the deploy of 0024.\nDROP TABLE `reports`;",
      "CREATE TABLE `x` (`id` text);--> statement-breakpoint\n-- safe: the code stopped reading slug\n-- in the deploy before this one.\nALTER TABLE `lessons` DROP COLUMN `slug`;",
      `-- safe: the same columns, one more check.\n${rebuild}`,
      "ALTER TABLE `lessons` ADD `slug` text;",
      "DROP INDEX `lessons_idx`;",
      "-- DROP TABLE `reports`;\nCREATE TABLE `x` (`id` text);",
    ];
    for (const sql of right) expect(problemsOf(sql), sql).toEqual([]);
  });

  it("refuses a rebuild of courses, whatever its comment says", () => {
    const sql = "-- safe: the same columns as before.\nCREATE TABLE `__new_courses` (`id` text);--> statement-breakpoint\n-- safe: the same columns as before.\nDROP TABLE `courses`;--> statement-breakpoint\n-- safe: the same columns as before.\nALTER TABLE `__new_courses` RENAME TO `courses`;";
    const problems = findMigrationProblems({ file: "0026_x.sql", sql });
    expect(problems).toHaveLength(3);
    for (const problem of problems) expect(problem).toContain("0018_api_keys.sql");
    expect(findMigrationProblems({ file: "0026_x.sql", sql: "-- safe: the same columns as before.\nALTER TABLE `courses_2` RENAME TO `courses`;" })[0]).toContain("0018_api_keys.sql");
    // A column of courses is not a rebuild.
    expect(findMigrationProblems({ file: "0026_x.sql", sql: "-- safe: nothing reads it since 0024.\nALTER TABLE `courses` DROP COLUMN `slug`;" })).toEqual([]);
  });
});
