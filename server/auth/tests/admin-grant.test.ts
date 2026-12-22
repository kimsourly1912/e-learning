// The SQL of `pnpm admin:grant` (M27, decision 0067) on the real schema, and the rule that nothing else sets is_admin.
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Client } from "@libsql/client";
import { beforeEach, describe, expect, it } from "vitest";
import { wranglerCommand } from "#server/db/wrangler-command";
import { createTestDb } from "#server/testing/db";
import { insertTestUser } from "#server/testing/users";
import type { Db } from "#server/utils/db";
import { newId } from "#server/utils/ids";
import { adminGrantArgs, adminGrantOutcome, adminGrantSql, checkedEmail, checkedEnvironment } from "../../../scripts/admin-grant-sql";

const ROOT = resolve(import.meta.dirname, "../../..");
let db: Db;
let client: Client;

beforeEach(async () => {
  ({ db, client } = await createTestDb());
  await insertTestUser({ db, id: "verified", emailVerified: true });
  await insertTestUser({ db, id: "unverified" });
});

async function grant(email: string) {
  let rows: unknown[] = [];
  for (const statement of adminGrantSql({ email, auditId: newId(), now: 1000 })) rows = (await client.execute(statement)).rows;
  return adminGrantOutcome(rows as unknown as Parameters<typeof adminGrantOutcome>[0]);
}

async function state() {
  const admins = (await client.execute("select id from user where is_admin = 1")).rows.map((row) => row.id);
  const audit = (await client.execute("select action, actor_id, target_type, target_id, metadata_json from audit_events")).rows.map((row) => ({ ...row }));
  return { admins, audit };
}

describe("pnpm admin:grant", () => {
  it("makes a verified account an admin, with one audit row that holds no email; a second run changes nothing", async () => {
    expect(await grant("Verified@Example.com")).toEqual({ ok: true, message: "Done: this account is now an admin." });
    const after = await state();
    expect(after.admins).toEqual(["verified"]);
    expect(after.audit).toEqual([{ action: "admin.grant", actor_id: null, target_type: "user", target_id: "verified", metadata_json: "{}" }]);
    expect(await grant("verified@example.com")).toMatchObject({ ok: true, message: expect.stringContaining("already an admin") });
    expect(await state()).toEqual(after);
  });

  it("changes nothing for an unknown or unverified email", async () => {
    expect(await grant("nobody@example.com")).toMatchObject({ ok: false, message: expect.stringContaining("No account") });
    expect(await grant("unverified@example.com")).toMatchObject({ ok: false, message: expect.stringContaining("hasn't verified") });
    expect(await state()).toEqual({ admins: [], audit: [] });
  });

  it("refuses an address that could leave the SQL text, and an unknown environment", () => {
    for (const bad of [undefined, "", "name", "a'b@example.com", "a@example.com' OR 1=1 --", "a b@example.com", "a;b@example.com", "a\\@example.com", "a\"@example.com", "a@example"]) {
      expect(() => checkedEmail(bad), String(bad)).toThrow("--email");
    }
    for (const bad of [undefined, "", "prod", "Production"]) expect(() => checkedEnvironment(bad)).toThrow("--env");
    expect(checkedEnvironment("staging")).toBe("staging");
  });
});

/** Every .ts and .vue source file of the app, tests and migrations left out. */
function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return ["tests", "node_modules", "migrations"].includes(entry.name) ? [] : sourceFiles(path);
    return /\.(ts|vue)$/.test(entry.name) ? [path] : [];
  });
}

/** A file's code with its comments blanked: they may name the columns. */
function codeOf(path: string) {
  return readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}

describe("the flags in the code", () => {
  const files = ["app", "server", "shared"].flatMap((dir) => sourceFiles(join(ROOT, dir)));

  it("nothing reads the unused user.is_author column (decision 0067)", () => {
    expect(files.length).toBeGreaterThan(200);
    expect(files.filter((file) => /is_author/.test(codeOf(file)))).toEqual([]);
  });

  it("no server code but the dev seed writes is_admin", () => {
    const writers = files.filter((file) => /\.set\(\{[^}]*isAdmin|\.values\(\{[^}]*isAdmin|set: \{[^}]*isAdmin|is_admin\s*=/.test(codeOf(file)));
    expect(writers.map((file) => file.slice(ROOT.length + 1))).toEqual(["server/dev/seed.ts"]);
  });
});

describe("the wrangler command of pnpm admin:grant", () => {
  it("runs wrangler's own script with Node, so it starts on Windows too", () => {
    const command = wranglerCommand(adminGrantArgs({ environment: "production", sql: "SELECT 1; SELECT 2;" }));
    expect(command.file).toBe(process.execPath);
    const [bin, ...args] = command.args;
    expect(bin).toMatch(/wrangler[\\/]bin[\\/]wrangler\.js$/);
    expect(args).toEqual(["d1", "execute", "DB", "--config", "wrangler.jsonc", "--env", "production", "--remote", "--yes", "--json", "--command", "SELECT 1; SELECT 2;"]);
  });
});
