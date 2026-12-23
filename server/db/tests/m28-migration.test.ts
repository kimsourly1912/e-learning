import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { createClient } from "@libsql/client";
import { expect, it } from "vitest";
import { publicNameKey } from "#server/features/authors/authors.rules";
import { migrationFiles } from "#server/testing/db";

// Migration 0025 (M28, decision 0078) fills the name key of the profiles that exist with SQL. It must give the key the code
// gives, or an author could take the name of one who was there before.

const NAMES = ["Dara Sok", "O'Neil-Smith 2", "  Spaced   Out ", "សុខ ដារ៉ា", "កុលាប", "José", "A.B_C", "日本 太郎", "Dara\u2019s School"];

async function databaseBefore0025() {
  const client = createClient({ url: ":memory:" });
  const files = migrationFiles();
  const run = async (file: string) => {
    for (const statement of readFileSync(file, "utf8").split("--> statement-breakpoint")) await client.execute(statement);
  };
  for (const file of files.filter((path) => basename(path) < "0025_")) await run(file);
  return { client, migrate: () => run(files.find((path) => basename(path).startsWith("0025_"))!) };
}

type Client = Awaited<ReturnType<typeof databaseBefore0025>>["client"];

async function insertAuthor(options: { client: Client; id: string; name: string }) {
  const { client, id, name } = options;
  await client.execute({ sql: "insert into user (id, name, email, created_at, updated_at) values (?, ?, ?, 1, 1)", args: [id, id, `${id}@example.com`] });
  await client.execute({ sql: "insert into author_profiles (user_id, public_name, bio, updated_at, version) values (?, ?, 'My bio', 7, 3)", args: [id, name] });
}

it("fills the key as publicNameKey does, and changes nothing else", async () => {
  const { client, migrate } = await databaseBefore0025();
  for (const [index, name] of NAMES.entries()) await insertAuthor({ client, id: `a${index}`, name });
  await migrate();
  const { rows } = await client.execute("select * from author_profiles order by user_id");
  expect(rows.map((row) => ({ ...row }))).toEqual(NAMES.map((name, index) => ({
    user_id: `a${index}`, public_name: name, bio: "My bio", updated_at: 7, version: 3, public_name_key: publicNameKey(name), public_name_changed_at: null,
  })));
});

it("leaves a name of marks only without a key, and stops at two look-alike names", async () => {
  const { client, migrate } = await databaseBefore0025();
  await insertAuthor({ client, id: "a1", name: "-- --" });
  await insertAuthor({ client, id: "a2", name: "Dara Sok" });
  await insertAuthor({ client, id: "a3", name: "dara-sok" });
  await expect(migrate()).rejects.toThrow("UNIQUE");
  expect((await client.execute("select public_name_key from author_profiles where user_id = 'a1'")).rows[0]!.public_name_key).toBeNull();
});
