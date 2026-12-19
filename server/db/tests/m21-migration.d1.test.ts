import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { migrationFiles } from "#server/testing/db";

const WRANGLER_BIN = resolve(import.meta.dirname, "../../../node_modules/wrangler/bin/wrangler.js");
const MIGRATION_0017 = migrationFiles().find((file) => basename(file).startsWith("0017_"))!;

// Migration 0017 (M21, decision 0057) run the way a deploy runs it: `wrangler d1 migrations apply` on a local D1 that
// is at 0016 and holds courses, exam questions, tries, certificates and a locked certificate name. The exam switch
// must land on the right courses, every certificate must be copied unchanged, and the rebuilt table must keep its
// keys, checks and indexes and the name lock trigger.

const dir = mkdtempSync(join(tmpdir(), "elearning-m21-"));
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

function d1Error(sql: string) {
  try {
    query(sql);
    return "";
  } catch (error) {
    return String((error as { stdout?: string }).stdout ?? "") + String((error as { stderr?: string }).stderr ?? "");
  }
}

const NOW = Date.UTC(2026, 11, 19);
const CERT_1 = "Aa1Bb2Cc3Dd4Ee5Ff6Gg7H";
const CERT_2 = "Zz9Yy8Xx7Ww6Vv5Uu4Tt3S";
const Q = `'true_false', 'P', '{}', '{"correct":true}'`;

// c1: a live exam question in a live section (keeps its exam). c2: its only exam question is removed. c3: its only
// exam question sits in a removed section. c4: no exam questions. c2 to c4 start with the exam off.
const SEED = `
INSERT INTO user (id, name, email, email_verified, created_at, updated_at) VALUES ('u1', 'Ann', 'ann@example.com', 1, ${NOW}, ${NOW}), ('u2', 'Bo', 'bo@example.com', 1, ${NOW}, ${NOW});
INSERT INTO profiles (user_id, nickname, avatar_id, certificate_name, created_at, updated_at) VALUES ('u1', 'ann_1', 'fox', 'Ann Lee', ${NOW}, ${NOW});
INSERT INTO courses (id, slug, title, created_at, updated_at) VALUES ('c1', 'one', 'One', ${NOW}, ${NOW}), ('c2', 'two', 'Two', ${NOW}, ${NOW}), ('c3', 'three', 'Three', ${NOW}, ${NOW}), ('c4', 'four', 'Four', ${NOW}, ${NOW});
INSERT INTO sections (id, course_id, title, removed_at, created_at, updated_at) VALUES ('s1', 'c1', 'S', NULL, ${NOW}, ${NOW}), ('s2', 'c2', 'S', NULL, ${NOW}, ${NOW}), ('s3', 'c3', 'S', ${NOW}, ${NOW}, ${NOW});
INSERT INTO questions (id, course_id, pool, section_id, type, prompt, content_json, answer_key_json, removed_at, created_at, updated_at) VALUES
  ('q1', 'c1', 'exam', 's1', ${Q}, NULL, ${NOW}, ${NOW}),
  ('q2', 'c2', 'exam', 's2', ${Q}, ${NOW}, ${NOW}, ${NOW}),
  ('q3', 'c3', 'exam', 's3', ${Q}, NULL, ${NOW}, ${NOW});
INSERT INTO exam_tries (id, user_id, course_id, try_number, status, question_count, pass_percent, started_at, deadline_at, closed_at, closed_by, correct_count, score_percent, section_scores_json) VALUES
  ('t1', 'u1', 'c1', 1, 'passed', 1, 70, ${NOW}, ${NOW + 60_000}, ${NOW + 1000}, 'submit', 1, 100, '[]'),
  ('t2', 'u2', 'c1', 1, 'passed', 1, 70, ${NOW}, ${NOW + 60_000}, ${NOW + 1000}, 'submit', 1, 100, '[]'),
  ('t3', 'u2', 'c2', 1, 'open', 1, 70, ${NOW}, ${NOW + 60_000}, NULL, NULL, NULL, NULL, NULL);
INSERT INTO certificates (id, user_id, course_id, exam_try_id, full_name, course_title, issued_at, name_corrected_at, version) VALUES
  ('${CERT_1}', 'u1', 'c1', 't1', 'Ann Lee', 'One', ${NOW + 1000}, NULL, 1),
  ('${CERT_2}', 'u2', 'c1', 't2', 'Bo Kim', 'One', ${NOW + 2000}, ${NOW + 3000}, 2);
`;

type Row = Record<string, unknown>;
let before: Row[];

beforeAll(() => {
  mkdirSync(migrationsDir);
  for (const file of migrationFiles().filter((path) => basename(path) < basename(MIGRATION_0017))) copyFileSync(file, join(migrationsDir, basename(file)));
  writeFileSync(
    config,
    JSON.stringify({
      name: "elearning-m21-test",
      compatibility_date: "2026-12-01",
      d1_databases: [{ binding: "DB", database_name: "test", database_id: "00000000-0000-0000-0000-000000000003", migrations_dir: "migrations" }],
    }),
  );
  expect(apply()).toBeNull();
  writeFileSync(join(dir, "seed.sql"), SEED);
  wrangler("d1", "execute", "DB", "--local", "--persist-to", state, "--file", join(dir, "seed.sql"));
  before = query("SELECT * FROM certificates ORDER BY id");
  copyFileSync(MIGRATION_0017, join(migrationsDir, basename(MIGRATION_0017)));
  expect(apply()).toBeNull();
}, 180_000);

describe("migration 0017 on local D1", { timeout: 120_000 }, () => {
  it("keeps the exam on only for courses with a live exam question in a live section", () => {
    expect(query("SELECT id, exam_enabled FROM courses ORDER BY id")).toEqual([
      { id: "c1", exam_enabled: 1 },
      { id: "c2", exam_enabled: 0 },
      { id: "c3", exam_enabled: 0 },
      { id: "c4", exam_enabled: 0 },
    ]);
    expect(d1Error("UPDATE courses SET exam_enabled = 2 WHERE id = 'c4'")).toContain("CHECK constraint failed");
    expect(d1Error(`INSERT INTO courses (id, slug, title, created_at, updated_at) VALUES ('c5', 'five', 'Five', ${NOW}, ${NOW})`)).toBe("");
    expect(query("SELECT exam_enabled FROM courses WHERE id = 'c5'")).toEqual([{ exam_enabled: 0 }]);
  });

  it("copies every certificate unchanged and leaves the schema whole", () => {
    expect(query("SELECT * FROM certificates ORDER BY id")).toEqual(before);
    expect(query("PRAGMA foreign_key_check")).toEqual([]);
    expect(query("PRAGMA quick_check")).toEqual([{ quick_check: "ok" }]);
    expect(query("SELECT name FROM sqlite_master WHERE name GLOB '__new*' OR sql LIKE '%\\_\\_new%' ESCAPE '\\'")).toEqual([]);
    expect(query("SELECT name FROM sqlite_master WHERE tbl_name = 'certificates' AND type = 'index' AND name NOT GLOB 'sqlite_*' ORDER BY name")).toEqual([
      { name: "certificates_exam_try_unique" },
      { name: "certificates_mine_idx" },
      { name: "certificates_one_per_course" },
    ]);
    expect(query("SELECT \"table\", \"from\", \"to\", on_delete FROM pragma_foreign_key_list('certificates') ORDER BY id, seq")).toEqual([
      { table: "exam_tries", from: "exam_try_id", to: "id", on_delete: "CASCADE" },
      { table: "exam_tries", from: "user_id", to: "user_id", on_delete: "CASCADE" },
      { table: "exam_tries", from: "course_id", to: "course_id", on_delete: "CASCADE" },
      { table: "courses", from: "course_id", to: "id", on_delete: "RESTRICT" },
      { table: "user", from: "user_id", to: "id", on_delete: "CASCADE" },
    ]);
  });

  it("takes a certificate without a try, and still refuses another learner's try, a second certificate and a bad name", () => {
    expect(d1Error(`INSERT INTO certificates (id, user_id, course_id, exam_try_id, full_name, course_title, issued_at) VALUES ('Nn1Nn2Nn3Nn4Nn5Nn6Nn7N', 'u1', 'c4', NULL, 'Ann Lee', 'Four', ${NOW})`)).toBe("");
    expect(d1Error(`INSERT INTO certificates (id, user_id, course_id, exam_try_id, full_name, course_title, issued_at) VALUES ('Mm1Mm2Mm3Mm4Mm5Mm6Mm7M', 'u1', 'c2', 't3', 'Ann Lee', 'Two', ${NOW})`)).toContain("FOREIGN KEY constraint failed");
    expect(d1Error(`INSERT INTO certificates (id, user_id, course_id, exam_try_id, full_name, course_title, issued_at) VALUES ('Pp1Pp2Pp3Pp4Pp5Pp6Pp7P', 'u1', 'c4', NULL, 'Ann Lee', 'Four', ${NOW})`)).toContain("UNIQUE constraint failed");
    expect(d1Error(`INSERT INTO certificates (id, user_id, course_id, exam_try_id, full_name, course_title, issued_at) VALUES ('Rr1Rr2Rr3Rr4Rr5Rr6Rr7R', 'u2', 'c3', NULL, 'Bo 9', 'Three', ${NOW})`)).toContain("CHECK constraint failed");
  });

  it("keeps the certificate name lock trigger working", () => {
    expect(query("SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'profiles'")).toEqual([{ name: "profiles_certificate_name_locked" }]);
    expect(d1Error("UPDATE profiles SET certificate_name = 'Anne Lee' WHERE user_id = 'u1'")).toContain("CERTIFICATE_NAME_LOCKED");
  });
});
