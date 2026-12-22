import { execFile } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { migrationFiles } from "#server/testing/db";

const run = promisify(execFile);
const WRANGLER_BIN = resolve(import.meta.dirname, "../../../node_modules/wrangler/bin/wrangler.js");
const MIGRATION_0020 = migrationFiles().find((file) => basename(file).startsWith("0020_"))!;
const NOW = Date.UTC(2026, 11, 22);

// Migration 0020 (M27, decision 0067) run the way a deploy runs it: `wrangler d1 migrations apply` on a local D1 at 0019
// that holds accounts, sessions and courses. Today's courses must go to the one author, nothing may be lost, and with
// no single author the migration must stop before it changes anything.

type Row = Record<string, unknown>;

/** A local D1 at migration 0019 with `seed` in it. */
async function databaseAt0019(seed: string) {
  const dir = mkdtempSync(join(tmpdir(), "elearning-m27-"));
  const migrationsDir = join(dir, "migrations");
  const config = join(dir, "wrangler.json");
  const target = ["--local", "--persist-to", join(dir, "state")];

  async function wrangler(...args: string[]) {
    try {
      const { stdout: output } = await run(process.execPath, [WRANGLER_BIN, ...args, ...target, "--config", config], {
        encoding: "utf8",
        cwd: dir,
        env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" },
      });
      return { output, error: "" };
    } catch (error) {
      const { stdout = "", stderr = "" } = error as { stdout?: string; stderr?: string };
      return { output: "", error: `${stdout}\n${stderr}` };
    }
  }

  async function apply() {
    const { error } = await wrangler("d1", "migrations", "apply", "DB");
    return error;
  }

  async function query(sql: string) {
    const { output, error } = await wrangler("d1", "execute", "DB", "--json", "--command", sql);
    return { rows: output === "" ? [] : (JSON.parse(output) as { results: Row[] }[])[0]!.results, error };
  }

  mkdirSync(migrationsDir);
  for (const file of migrationFiles().filter((path) => basename(path) < basename(MIGRATION_0020))) copyFileSync(file, join(migrationsDir, basename(file)));
  writeFileSync(
    config,
    JSON.stringify({
      name: "elearning-m27-test",
      compatibility_date: "2026-12-01",
      d1_databases: [{ binding: "DB", database_name: "test", database_id: "00000000-0000-0000-0000-000000000027", migrations_dir: "migrations" }],
    }),
  );
  expect(await apply()).toBe("");
  writeFileSync(join(dir, "seed.sql"), seed);
  expect(await wrangler("d1", "execute", "DB", "--file", join(dir, "seed.sql"))).toMatchObject({ error: "" });
  copyFileSync(MIGRATION_0020, join(migrationsDir, basename(MIGRATION_0020)));
  return { apply, query };
}

function users(rows: [id: string, name: string, isAuthor: 0 | 1][]) {
  const values = rows.map(([id, name, isAuthor]) => `('${id}', '${name}', '${id}@example.com', 1, ${isAuthor}, ${NOW}, ${NOW})`);
  return `INSERT INTO user (id, name, email, email_verified, is_author, created_at, updated_at) VALUES ${values.join(", ")};`;
}

const COURSES = `
INSERT INTO categories (id, name, slug, created_at, updated_at) VALUES ('cat', 'Data', 'data', ${NOW}, ${NOW});
INSERT INTO courses (id, slug, title, status, category_id, published_at, created_at, updated_at) VALUES ('c1', 'one', 'One', 'published', 'cat', ${NOW}, ${NOW}, ${NOW}), ('c2', 'two', 'Two', 'draft', NULL, NULL, ${NOW}, ${NOW});
INSERT INTO sections (id, course_id, title, created_at, updated_at) VALUES ('s1', 'c1', 'S', ${NOW}, ${NOW});
`;

describe("migration 0020 on local D1", { concurrent: true, timeout: 180_000 }, () => {
  it("gives today's courses to the one author and loses nothing", async ({ expect }) => {
    const { apply, query } = await databaseAt0019(`
      ${users([["owner", "  Owner Name ", 1], ["learner", "Bo", 0]])}
      INSERT INTO session (id, user_id, token, expires_at, absolute_expires_at, created_at, updated_at) VALUES ('se1', 'owner', 't1', ${NOW}, ${NOW}, ${NOW}, ${NOW}), ('se2', 'learner', 't2', ${NOW}, ${NOW}, ${NOW}, ${NOW});
      INSERT INTO account (id, account_id, provider_id, user_id, created_at, updated_at) VALUES ('ac1', 'owner', 'credential', 'owner', ${NOW}, ${NOW});
      ${COURSES}
    `);
    expect(await apply()).toBe("");

    expect((await query("SELECT id, is_admin, author_status, suspended_at, suspended_reason, suspended_by FROM user ORDER BY id")).rows).toEqual([
      { id: "learner", is_admin: 0, author_status: "none", suspended_at: null, suspended_reason: null, suspended_by: null },
      { id: "owner", is_admin: 1, author_status: "active", suspended_at: null, suspended_reason: null, suspended_by: null },
    ]);
    expect((await query("SELECT id, status, owner_id FROM courses ORDER BY id")).rows).toEqual([
      { id: "c1", status: "published", owner_id: "owner" },
      { id: "c2", status: "draft", owner_id: "owner" },
    ]);
    expect((await query("SELECT user_id, public_name, bio, version FROM author_profiles")).rows).toEqual([{ user_id: "owner", public_name: "Owner Name", bio: "", version: 1 }]);
    expect((await query("SELECT (SELECT count(*) FROM session) AS sessions, (SELECT count(*) FROM account) AS accounts, (SELECT count(*) FROM sections) AS sections")).rows).toEqual([
      { sessions: 2, accounts: 1, sections: 1 },
    ]);
    expect((await query("PRAGMA foreign_key_check")).rows).toEqual([]);

    expect((await query(`INSERT INTO courses (id, slug, title, created_at, updated_at) VALUES ('c3', 'x', 'X', ${NOW}, ${NOW})`)).error).toContain("COURSE_OWNER_REQUIRED");
    expect((await query("UPDATE courses SET owner_id = NULL WHERE id = 'c2'")).error).toContain("COURSE_OWNER_REQUIRED");
    expect((await query("DELETE FROM user WHERE id = 'owner'")).error).toContain("FOREIGN KEY constraint failed");
  });

  it.each([
    ["no author", users([["a", "Ann", 0], ["b", "Bo", 0]])],
    ["two authors", users([["a", "Ann", 1], ["b", "Bo", 1]])],
  ])("stops and changes nothing when courses exist and there is %s", async (_name, seed) => {
    const { apply, query } = await databaseAt0019(seed + COURSES);
    expect(await apply()).toContain("BATCH_GUARD_FAILED");
    expect((await query("SELECT name FROM sqlite_master WHERE name GLOB 'author_*' OR name GLOB 'courses_owner*'")).rows).toEqual([]);
    expect((await query("SELECT name FROM pragma_table_info('user') WHERE name IN ('is_admin', 'author_status')")).rows).toEqual([]);
    expect((await query("SELECT name FROM d1_migrations WHERE name GLOB '0020*'")).rows).toEqual([]);
  });

  it("runs on a database with no courses and no author, and makes nobody an admin", async ({ expect }) => {
    const { apply, query } = await databaseAt0019(users([["a", "Ann", 0]]));
    expect(await apply()).toBe("");
    expect((await query("SELECT is_admin, author_status FROM user")).rows).toEqual([{ is_admin: 0, author_status: "none" }]);
  });
});
