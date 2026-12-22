import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getPlatformProxy } from "wrangler";
import { runBackup } from "#server/backup/backup";
import { decryptBackup, importPrivateKey } from "#server/backup/backup-crypto";
import { MAX_STATEMENT_BYTES } from "#server/backup/sql-dump";
import { createBackupKeyPair } from "#server/backup/tests/keys";
import { createLocalD1Db } from "#server/testing/d1";
import { insertTestUser } from "#server/testing/users";
import type { BackupBucket } from "#server/backup/backup.types";

const WRANGLER_BIN = resolve(import.meta.dirname, "../../../node_modules/wrangler/bin/wrangler.js");

// Plan M14 "one backup restored into a scratch D1": a backup of a local D1 built from the real migrations is
// decrypted and loaded into an empty local D1 the way the owner restores one (`wrangler d1 execute --file`), and every
// table, row, index, view and trigger must come back the same.

interface RawD1 {
  prepare(sql: string): { bind(...values: unknown[]): { run(): Promise<unknown> }; all<T>(): Promise<{ results: T[] }> };
}

const NOW = Date.UTC(2026, 11, 12, 20, 0, 0);
// 400,000 characters of valid JSON: four times D1's statement limit, with quotes, Khmer, emoji and line breaks.
// Markdown just under the 100,000-character limit, and over the dump's 90,000-byte statement limit.
const LONG_DOCUMENT = Array.from({ length: 560 }, (_, index) => `Lesson ${index}: it's "quoted"; -- not SQL ខ្មែរ 😀 ${"x".repeat(120)}`).join("\n\n");

const source = await createLocalD1Db();
const sourceD1 = source.d1 as unknown as RawD1;
const scratchDir = mkdtempSync(join(tmpdir(), "elearning-restore-"));
const scratchConfig = join(scratchDir, "wrangler.json");
let restored: Awaited<ReturnType<typeof getPlatformProxy<{ DB: RawD1 }>>>;
let dumpSql = "";

async function seed() {
  await insertTestUser({ db: source.db, id: "user-1", emailVerified: true });
  const run = (sql: string, ...values: unknown[]) => sourceD1.prepare(sql).bind(...values).run();
  await run(
    "INSERT INTO categories (id, name, slug, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    "cat-1",
    "Data & SQL — it's 'fun'; ☺",
    "data-sql",
    3,
    NOW,
    NOW,
  );
  await run(
    "INSERT INTO courses (id, slug, title, summary, description, category_id, status, published_at, created_at, updated_at, owner_id) " +
      "VALUES (?, ?, ?, ?, ?, ?, 'published', ?, ?, ?, ?)",
    "course-1",
    "intro-sql",
    "Intro to SQL",
    "a\u0000b",
    "Line one\nLine two\r\n'quoted'",
    "cat-1",
    NOW,
    NOW,
    NOW,
    "user-1",
  );
  await run(
    "INSERT INTO sections (id, course_id, title, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
    "section-1",
    "course-1",
    "Basics",
    NOW,
    NOW,
  );
  await run(
    "INSERT INTO lessons (id, course_id, section_id, type, title, slug, duration_seconds, document_body, created_at, updated_at) " +
      "VALUES (?, ?, ?, 'document', ?, 'a-long-lesson', ?, ?, ?, ?)",
    "lesson-doc",
    "course-1",
    "section-1",
    "A long lesson",
    600,
    LONG_DOCUMENT,
    NOW,
    NOW,
  );
  await run(
    "INSERT INTO lessons (id, course_id, section_id, type, title, slug, duration_seconds, video_source, video_ref, created_at, updated_at) " +
      "VALUES (?, ?, ?, 'video', ?, 'a-video', ?, 'youtube', ?, ?, ?)",
    "lesson-video",
    "course-1",
    "section-1",
    "A video",
    90,
    "dQw4w9WgXcQ",
    NOW,
    NOW,
  );
}

async function snapshot(d1: RawD1) {
  const schema = (
    await d1
      .prepare(
        "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite\\_%' ESCAPE '\\' " +
          "AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\' ORDER BY type, name",
      )
      .all<{ type: string; name: string; sql: string | null }>()
  ).results;
  const rows: Record<string, unknown[]> = {};
  for (const table of schema.filter((entry) => entry.type === "table")) {
    const result = await d1.prepare(`SELECT * FROM "${table.name}"`).all<Record<string, unknown>>();
    rows[table.name] = result.results.map((row) => JSON.stringify(row)).sort();
  }
  return { schema, rows };
}

beforeAll(async () => {
  await seed();
  const keys = await createBackupKeyPair();
  let stored: Uint8Array | undefined;
  const bucket: BackupBucket = {
    put: async (_key, value) => {
      stored = new Uint8Array(value);
    },
    list: async () => ({ objects: [], truncated: false }),
    delete: async () => {},
  };
  await runBackup({ db: source.d1 as never, bucket, publicKeyPem: keys.publicKeyPem, now: NOW, log: () => {} });
  dumpSql = new TextDecoder().decode(await decryptBackup({
    input: stored!,
    privateKey: await importPrivateKey(keys.privateKeyPem),
  }));

  const dumpFile = join(scratchDir, "restore.sql");
  writeFileSync(dumpFile, dumpSql);
  writeFileSync(
    scratchConfig,
    JSON.stringify({
      name: "elearning-restore-check",
      compatibility_date: "2026-12-01",
      d1_databases: [{ binding: "DB", database_name: "scratch", database_id: "00000000-0000-0000-0000-000000000002" }],
    }),
  );
  const state = join(scratchDir, "state");
  // Node runs wrangler's own script: Windows can't spawn pnpm (a .cmd file) without a shell.
  execFileSync(
    process.execPath,
    [WRANGLER_BIN, "d1", "execute", "DB", "--local", "--file", dumpFile, "--config", scratchConfig, "--persist-to", state, "--yes"],
    { stdio: "pipe", env: { ...process.env, WRANGLER_SEND_METRICS: "false" } },
  );
  restored = await getPlatformProxy<{ DB: RawD1 }>({ configPath: scratchConfig, persist: { path: join(state, "v3") } });
}, 120_000);

afterAll(async () => {
  await restored?.dispose();
  await source.dispose();
});

describe("a backup restored into a scratch D1", () => {
  it("keeps every statement under D1's 100 KB limit", () => {
    const statements = dumpSql.split(/;\n(?=INSERT|UPDATE|DELETE|DROP|CREATE|PRAGMA)/);
    expect(statements.length).toBeGreaterThan(10);
    for (const statement of statements) expect(new TextEncoder().encode(statement).length).toBeLessThanOrEqual(MAX_STATEMENT_BYTES);
    expect(dumpSql).toContain("_backup_long_values");
  });

  it("gives back every table, row, index, view and trigger", async () => {
    const before = await snapshot(sourceD1);
    const after = await snapshot(restored.env.DB);
    expect(after.schema).toEqual(before.schema);
    expect(Object.keys(before.rows).length).toBeGreaterThan(20);
    expect(after.rows).toEqual(before.rows);
    expect(after.rows.lessons?.some((row) => (row as string).includes("ខ្មែរ 😀"))).toBe(true);
  });

  it("leaves no helper table and no broken foreign key", async () => {
    const helper = await restored.env.DB.prepare("SELECT name FROM sqlite_master WHERE name = '_backup_long_values'").all();
    expect(helper.results).toEqual([]);
    const broken = await restored.env.DB.prepare("PRAGMA foreign_key_check").all();
    expect(broken.results).toEqual([]);
  });
});
