import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { buildLessonValues, withValues } from "#server/db/m15-values";
import { migrationFiles } from "#server/testing/db";
import type { LessonRow, LessonValues } from "#server/db/m15-values";

const WRANGLER_BIN = resolve(import.meta.dirname, "../../../node_modules/wrangler/bin/wrangler.js");
const MIGRATION_0013 = migrationFiles().find((file) => basename(file).startsWith("0013_"))!;
const MIGRATION_0014 = migrationFiles().find((file) => basename(file).startsWith("0014_"))!;
const MIGRATION_0015 = migrationFiles().find((file) => basename(file).startsWith("0015_"))!;
const MIGRATION_0016 = migrationFiles().find((file) => basename(file).startsWith("0016_"))!;

// Migration 0013 (decision 0046) run the way a deploy runs it: `wrangler d1 migrations apply` on a local D1 that is
// at 0012 and holds rows in every table of the chain it rebuilds. Every row must survive with its keys, the values
// must land, and the guard must stop the whole migration (nothing half done) when the values are missing or stale.

const dir = mkdtempSync(join(tmpdir(), "elearning-m15-"));
const migrationsDir = join(dir, "migrations");
const config = join(dir, "wrangler.json");
const state = join(dir, "state");

function wrangler(...args: string[]) {
  return execFileSync(process.execPath, [WRANGLER_BIN, ...args, "--config", config], {
    encoding: "utf8",
    cwd: dir,
    env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" },
    stdio: ["ignore", "pipe", "pipe"],
  });
}

function query<T>(sql: string): T[] {
  const output = wrangler("d1", "execute", "DB", "--local", "--persist-to", state, "--json", "--command", sql);
  return (JSON.parse(output) as { results: T[] }[])[0]!.results;
}

function apply() {
  try {
    wrangler("d1", "migrations", "apply", "DB", "--local", "--persist-to", state);
    return null;
  } catch (error) {
    const { stdout = "", stderr = "" } = error as { stdout?: string; stderr?: string };
    return `${stdout}\n${stderr}`;
  }
}

function write0013(values: LessonValues[]) {
  writeFileSync(join(migrationsDir, basename(MIGRATION_0013)), withValues({ migration: readFileSync(MIGRATION_0013, "utf8"), values }));
}

const NOW = Date.UTC(2026, 11, 16);
const DOC = (text: string) => JSON.stringify({ type: "doc", content: [{ type: "heading", attrs: { level: 1 }, content: [{ type: "text", text }] }, { type: "codeBlock", attrs: { language: "sql" }, content: [{ type: "text", text: "SELECT 'a';" }] }] }).replaceAll("'", "''");
const QUESTION = `'{"choices":[]}', '{"correct":true}'`;

const SEED = `
INSERT INTO user (id, name, email, created_at, updated_at) VALUES ('u1', 'Ann', 'ann@example.com', ${NOW}, ${NOW});
INSERT INTO courses (id, slug, title, created_at, updated_at) VALUES ('c1', 'sql', 'SQL', ${NOW}, ${NOW}), ('c2', 'git', 'Git', ${NOW}, ${NOW});
INSERT INTO sections (id, course_id, title, created_at, updated_at) VALUES ('s1', 'c1', 'Basics', ${NOW}, ${NOW}), ('s2', 'c2', 'Basics', ${NOW}, ${NOW});
INSERT INTO lessons (id, course_id, section_id, type, title, sort_order, duration_seconds, video_source, video_ref, document_body, pdf_key, removed_at, version, created_at, updated_at) VALUES
  ('l1', 'c1', 's1', 'document', 'Select', 0, 60, NULL, NULL, '${DOC("It's SELECT")}', 'lesson-pdfs/l1/a.pdf', NULL, 3, ${NOW}, ${NOW}),
  ('l2', 'c1', 's1', 'video', 'Select', 1, 60, 'youtube', 'dQw4w9WgXcQ', NULL, NULL, NULL, 1, ${NOW}, ${NOW}),
  ('l3', 'c1', 's1', 'quiz', 'Check', 2, 60, NULL, NULL, NULL, NULL, ${NOW}, 2, ${NOW}, ${NOW}),
  ('l4', 'c2', 's2', 'document', 'Select', 0, 60, NULL, NULL, '{"type":"doc","content":[]}', NULL, NULL, 1, ${NOW}, ${NOW});
INSERT INTO questions (id, course_id, pool, lesson_id, section_id, type, prompt, content_json, answer_key_json, explanation, created_at, updated_at) VALUES
  ('q1', 'c1', 'lesson', 'l3', NULL, 'true_false', 'Unique?', ${QUESTION}, 'Yes', ${NOW}, ${NOW}),
  ('q2', 'c1', 'exam', NULL, 's1', 'true_false', 'Null?', ${QUESTION}, NULL, ${NOW}, ${NOW});
INSERT INTO course_progress (user_id, course_id, started_at, last_lesson_id, last_activity_at) VALUES ('u1', 'c1', ${NOW}, 'l2', ${NOW});
INSERT INTO lesson_progress (user_id, course_id, lesson_id, video_position_seconds, completed_at, completed_via, created_at, updated_at) VALUES
  ('u1', 'c1', 'l1', 0, ${NOW}, 'document', ${NOW}, ${NOW}), ('u1', 'c1', 'l2', 42, NULL, NULL, ${NOW}, ${NOW});
INSERT INTO quiz_attempts (id, user_id, course_id, lesson_id, answers_json, correct_count, question_count, score_percent, passed, created_at) VALUES
  ('a1', 'u1', 'c1', 'l3', '[]', 1, 1, 100, 1, ${NOW});
INSERT INTO exam_tries (id, user_id, course_id, try_number, question_count, pass_percent, started_at, deadline_at) VALUES ('t1', 'u1', 'c1', 1, 1, 70, ${NOW}, ${NOW + 1});
INSERT INTO exam_try_questions (try_id, position, question_id, section_id, content_json, answer_key_json) VALUES ('t1', 1, 'q2', 's1', '{}', '{}');
`;

const CHAIN = ["questions", "course_progress", "lesson_progress", "quiz_attempts", "exam_try_questions"];
const LESSON_COLUMNS = "id, course_id, section_id, type, title, sort_order, duration_seconds, video_source, video_ref, pdf_key, removed_at, version, created_at, updated_at";

type Rows = Record<string, unknown>[];
let before: Record<string, Rows>;
let values: LessonValues[];

function snapshot() {
  const out: Record<string, Rows> = { lessons: query(`SELECT ${LESSON_COLUMNS} FROM lessons ORDER BY id`) };
  for (const table of CHAIN) out[table] = query(`SELECT * FROM ${table} ORDER BY rowid`);
  return out;
}

function lessonColumns() {
  return query<{ name: string }>("SELECT name FROM pragma_table_info('lessons')").map((column) => column.name);
}

function d1Error(sql: string) {
  try {
    query(sql);
    return "";
  } catch (error) {
    return String((error as { stderr?: string; stdout?: string }).stdout ?? "") + String((error as { stderr?: string }).stderr ?? "");
  }
}

beforeAll(() => {
  mkdirSync(migrationsDir);
  // The migrations before 0013 only: later ones (0014 on) need 0013's columns.
  for (const file of migrationFiles().filter((path) => basename(path) < basename(MIGRATION_0013))) copyFileSync(file, join(migrationsDir, basename(file)));
  writeFileSync(
    config,
    JSON.stringify({
      name: "elearning-m15-test",
      compatibility_date: "2026-12-01",
      d1_databases: [{ binding: "DB", database_name: "test", database_id: "00000000-0000-0000-0000-000000000002", migrations_dir: "migrations" }],
    }),
  );
  expect(apply()).toBeNull();
  writeFileSync(join(dir, "seed.sql"), SEED);
  wrangler("d1", "execute", "DB", "--local", "--persist-to", state, "--file", join(dir, "seed.sql"));
  before = snapshot();
}, 120_000);

describe("migration 0013 on local D1", () => {
  it("stops, with nothing changed, when a lesson has no values or a document changed after the values were built", async () => {
    const rows = query<LessonRow>("SELECT id, course_id, title, type, version, document_body FROM lessons");
    values = await buildLessonValues(rows);
    expect(values.map((row) => [row.id, row.slug])).toEqual([["l1", "select"], ["l2", "select-2"], ["l3", "check"], ["l4", "select"]]);

    write0013(values.slice(1));
    expect(apply()).toContain("BATCH_GUARD_FAILED");
    write0013(values.map((row) => (row.id === "l1" ? { ...row, version: 2 } : row)));
    expect(apply()).toContain("BATCH_GUARD_FAILED");

    expect(lessonColumns()).not.toContain("slug");
    expect(query("SELECT name FROM sqlite_master WHERE name GLOB '_m15*' OR name GLOB '__new*'")).toEqual([]);
    expect(query("SELECT name FROM d1_migrations WHERE name GLOB '0013*'")).toEqual([]);
    expect(snapshot()).toEqual(before);
  }, 120_000);

  it("keeps every row and key, writes the slugs and Markdown, and leaves the schema whole", () => {
    // The block also holds the other environment's lessons (production deploys the same file): they are ignored.
    write0013([...values, { id: "other-environment", version: 1, slug: "elsewhere", markdown: "## Elsewhere\n" }]);
    expect(apply()).toBeNull();

    expect(snapshot()).toEqual(before);
    expect(query("SELECT id, slug, slug_locked_at, description, document_body FROM lessons ORDER BY id")).toEqual([
      { id: "l1", slug: "select", slug_locked_at: null, description: "", document_body: "## It's SELECT\n\n```sql\nSELECT 'a';\n```\n" },
      { id: "l2", slug: "select-2", slug_locked_at: null, description: "", document_body: null },
      { id: "l3", slug: "check", slug_locked_at: null, description: "", document_body: null },
      { id: "l4", slug: "select", slug_locked_at: null, description: "", document_body: "" },
    ]);

    expect(query("PRAGMA foreign_key_check")).toEqual([]);
    // D1 refuses integrity_check (SQLITE_AUTH); quick_check runs the same checks except index contents.
    expect(query("PRAGMA quick_check")).toEqual([{ quick_check: "ok" }]);
    expect(query("SELECT name FROM sqlite_master WHERE name GLOB '_m15*' OR name GLOB '__new*' OR sql LIKE '%\\_\\_new%' ESCAPE '\\'")).toEqual([]);
    const targets = query<{ table: string; target: string }>(
      CHAIN.map((table) => `SELECT DISTINCT '${table}' AS "table", "table" AS target FROM pragma_foreign_key_list('${table}')`).join(" UNION ") + " ORDER BY 1, 2",
    );
    expect(targets).toEqual([
      { table: "course_progress", target: "courses" },
      { table: "course_progress", target: "lessons" },
      { table: "course_progress", target: "user" },
      { table: "exam_try_questions", target: "exam_tries" },
      { table: "exam_try_questions", target: "questions" },
      { table: "exam_try_questions", target: "sections" },
      { table: "lesson_progress", target: "course_progress" },
      { table: "lesson_progress", target: "lessons" },
      { table: "questions", target: "lessons" },
      { table: "questions", target: "sections" },
      { table: "quiz_attempts", target: "lessons" },
      { table: "quiz_attempts", target: "user" },
    ]);
    expect(query("SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'lessons'")).toEqual([{ name: "lessons_slug_locked" }]);
  }, 120_000);

  it("keeps the foreign keys and checks working after the rebuild", () => {
    expect(d1Error("DELETE FROM lessons WHERE id = 'l1'")).toContain("FOREIGN KEY constraint failed");
    expect(d1Error("INSERT INTO lessons (id, course_id, section_id, type, title, slug, duration_seconds, document_body, created_at, updated_at) VALUES ('l5', 'c1', 's1', 'document', 'New', 'select', 60, '', 1, 1)")).toContain("UNIQUE constraint failed");
    expect(d1Error("UPDATE lessons SET document_body = NULL WHERE id = 'l4'")).toContain("CHECK constraint failed");
    query("UPDATE lessons SET slug_locked_at = 1 WHERE id = 'l2'");
    expect(d1Error("UPDATE lessons SET slug = 'other' WHERE id = 'l2'")).toContain("LESSON_SLUG_LOCKED");
    query("DELETE FROM quiz_attempts; DELETE FROM lessons WHERE id = 'l3'");
    expect(query("SELECT id FROM questions")).toEqual([{ id: "q2" }]);
  }, 120_000);
});

// Migration 0014 (M16, decision 0047) on the database 0013 just rebuilt, applied the way a deploy applies it.
describe("migration 0014 on local D1", () => {
  it("locks the slugs of live lessons in published courses only and keeps an existing lock", () => {
    query(`INSERT INTO categories (id, name, slug, created_at, updated_at) VALUES ('k1', 'Data', 'data', ${NOW}, ${NOW})`);
    query(`UPDATE courses SET status = 'published', published_at = ${NOW}, category_id = 'k1' WHERE id = 'c1'`);
    query(`INSERT INTO lessons (id, course_id, section_id, type, title, slug, duration_seconds, document_body, removed_at, created_at, updated_at) VALUES ('l6', 'c1', 's1', 'document', 'Old', 'old', 60, '', ${NOW}, 1, 1)`);
    const started = Date.now();

    copyFileSync(MIGRATION_0014, join(migrationsDir, basename(MIGRATION_0014)));
    expect(apply()).toBeNull();

    const locks = Object.fromEntries(query<{ id: string; lockedAt: number | null }>("SELECT id, slug_locked_at AS lockedAt FROM lessons ORDER BY id").map((row) => [row.id, row.lockedAt]));
    // l1: live, published course. l2: already locked (by the test above) keeps its time. l4: a draft course. l6: removed.
    expect(locks).toMatchObject({ l2: 1, l4: null, l6: null });
    expect(locks.l1).toBeGreaterThanOrEqual(started - 60_000);
    expect(locks.l1).toBeLessThanOrEqual(Date.now() + 60_000);
    expect(d1Error("UPDATE lessons SET slug = 'moved' WHERE id = 'l1'")).toContain("LESSON_SLUG_LOCKED");
    expect(query("SELECT name FROM d1_migrations WHERE name GLOB '0014*'")).toHaveLength(1);
  }, 120_000);
});

// Migration 0015 (M20, decision 0054) on the same database: the slug locks and the unique slug indexes go, the locked
// slugs and the format CHECK stay.
describe("migration 0015 on local D1", () => {
  it("drops the slug lock triggers and the unique slug indexes, so a locked or repeated slug saves", () => {
    copyFileSync(MIGRATION_0015, join(migrationsDir, basename(MIGRATION_0015)));
    expect(apply()).toBeNull();

    const names = "('courses_slug_locked', 'lessons_slug_locked', 'courses_slug_unique', 'lessons_course_slug_unique')";
    expect(query(`SELECT name FROM sqlite_master WHERE name IN ${names}`)).toEqual([]);
    // l1 was locked by 0014; l2 takes l1's slug in the same course.
    query("UPDATE lessons SET slug = 'moved' WHERE id = 'l1'");
    query("UPDATE lessons SET slug = 'moved' WHERE id = 'l2'");
    query("UPDATE courses SET slug = 'moved' WHERE id = 'c1'");
    expect(query("SELECT id, slug FROM lessons WHERE id IN ('l1', 'l2') ORDER BY id")).toEqual([{ id: "l1", slug: "moved" }, { id: "l2", slug: "moved" }]);
    expect(d1Error("UPDATE lessons SET slug = 'Not A Slug' WHERE id = 'l1'")).toContain("CHECK constraint failed");
    expect(query("SELECT name FROM d1_migrations WHERE name GLOB '0015*'")).toHaveLength(1);
  }, 120_000);
});

// Migration 0016 (decision 0054): the unused lessons.slug_locked_at column goes, the rows and their slugs stay.
describe("migration 0016 on local D1", () => {
  it("drops lessons.slug_locked_at and keeps the lessons", () => {
    const lessons = query("SELECT id, slug FROM lessons ORDER BY id");
    expect(query("SELECT name FROM pragma_table_info('lessons') WHERE name = 'slug_locked_at'")).toHaveLength(1);

    copyFileSync(MIGRATION_0016, join(migrationsDir, basename(MIGRATION_0016)));
    expect(apply()).toBeNull();

    expect(query("SELECT name FROM pragma_table_info('lessons') WHERE name = 'slug_locked_at'")).toEqual([]);
    expect(query("SELECT id, slug FROM lessons ORDER BY id")).toEqual(lessons);
    expect(d1Error("UPDATE lessons SET slug = 'Not A Slug' WHERE id = 'l1'")).toContain("CHECK constraint failed");
    expect(query("SELECT name FROM d1_migrations WHERE name GLOB '0016*'")).toHaveLength(1);
  }, 120_000);
});
