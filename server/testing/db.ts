// Server tests only: an in-memory SQLite database built from the real migration files, in order.
// Never imported by app code, so @libsql/client (a dev dependency) never reaches the Worker bundle.
import { readdirSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { createClient } from "@libsql/client";
import { drizzle } from "drizzle-orm/libsql";
import * as schema from "#server/db/schema";
import type { Db } from "#server/utils/db";

const MIGRATIONS_DIR = resolve(import.meta.dirname, "../db/migrations/sqlite");

export function migrationFiles() {
  return readdirSync(MIGRATIONS_DIR)
    .filter((name) => name.endsWith(".sql"))
    .sort()
    .map((name) => join(MIGRATIONS_DIR, name));
}

export interface TestDbOptions {
  /** Stop before the first migration whose file name starts with this (`"0016_"`): a test of what an earlier deploy had. */
  before?: string;
}

/** A fresh database with every migration applied. Foreign keys are on, as D1 has them by default. */
export async function createTestDb(options: TestDbOptions = {}) {
  const { before } = options;
  const client = createClient({ url: ":memory:" });
  await client.execute("PRAGMA foreign_keys = ON");
  for (const file of migrationFiles()) {
    if (before && basename(file) >= before) break;
    const statements = readFileSync(file, "utf8")
      .split("--> statement-breakpoint")
      .map((statement) => statement.trim())
      .filter((statement) => statement.length > 0);
    for (const statement of statements) await client.execute(statement);
  }
  const db: Db = drizzle(client, { schema });
  return { db, client };
}
