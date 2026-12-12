// Server tests only: a local D1 database (Miniflare, the same engine as `wrangler dev`) built from the
// real migrations. Used where SQLite and D1 may differ, such as batches and guards: drizzle's D1
// driver has its own batch code, which libsql tests never run.
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/d1";
import { getPlatformProxy } from "wrangler";
import * as schema from "#server/db/schema";
import { migrationFiles } from "#server/testing/db";
import type { Db } from "#server/utils/db";

interface D1Env {
  DB: Parameters<typeof drizzle>[0];
}

/**
 * A fresh in-memory local D1 with every migration applied. Call dispose() when done. `d1` is the raw binding, for code
 * that takes the D1 API itself (the backup Worker).
 */
export async function createLocalD1Db() {
  const dir = mkdtempSync(join(tmpdir(), "elearning-d1-"));
  const configPath = join(dir, "wrangler.json");
  writeFileSync(
    configPath,
    JSON.stringify({
      name: "elearning-test",
      compatibility_date: "2026-12-01",
      d1_databases: [{ binding: "DB", database_name: "test", database_id: "00000000-0000-0000-0000-000000000001" }],
    }),
  );
  const { env, dispose } = await getPlatformProxy<D1Env>({ configPath, persist: false });
  for (const file of migrationFiles()) {
    const statements = readFileSync(file, "utf8")
      .split("--> statement-breakpoint")
      .map((statement) => statement.trim())
      .filter((statement) => statement.length > 0);
    for (const statement of statements) await env.DB.prepare(statement).run();
  }
  const db: Db = drizzle(env.DB, { schema });
  return { db, d1: env.DB, dispose };
}
