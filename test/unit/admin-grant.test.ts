// The SQL of `pnpm admin:grant` (M27, decision 0067) on the real schema, and the rule that nothing else sets is_admin.
import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Client } from "@libsql/client";
import { beforeEach, describe, expect, it } from "vitest";
import { wranglerCommand } from "#server/db/wrangler-command";
import { session, user } from "#server/db/schema/auth";
import { createTestDb } from "#server/testing/db";
import { insertTestUser } from "#server/testing/users";
import type { Db } from "#server/utils/db";
import { newId } from "#server/utils/ids";
import { adminGrantArgs, adminGrantOutcome, adminGrantSql, adminRevokeOutcome, adminRevokeSql, checkedEmail, checkedEnvironment } from "../../scripts/admin-grant-sql";

const ROOT = resolve(import.meta.dirname, "../..");
let db: Db;
let client: Client;

beforeEach(async () => {
  ({ db, client } = await createTestDb());
  await insertTestUser({ db, id: "verified", emailVerified: true });
  await insertTestUser({ db, id: "unverified" });
});

async function run(statements: string[]) {
  let rows: unknown[] = [];
  for (const statement of statements) rows = (await client.execute(statement)).rows;
  return rows as Parameters<typeof adminGrantOutcome>[0];
}

const grant = async (email: string) => adminGrantOutcome(await run(adminGrantSql({ email, auditId: newId(), now: 1000 })));
const revoke = async (email: string) => adminRevokeOutcome(await run(adminRevokeSql({ email, auditId: newId(), now: 2000 })));

const signInRow = (userId: string) => ({ id: newId(), userId, token: newId(), expiresAt: new Date(9e12), absoluteExpiresAt: new Date(9e12), createdAt: new Date(), updatedAt: new Date() });

async function state() {
  const admins = (await client.execute("select id from user where is_admin = 1")).rows.map((row) => row.id);
  const audit = (await client.execute("select action, actor_id, target_type, target_id, metadata_json from audit_events")).rows.map((row) => ({ ...row }));
  return { admins, audit };
}

describe("pnpm admin:grant", () => {
  it("makes a verified account an admin, with one audit row that holds no email; a second run changes nothing", async () => {
    expect(await grant("Verified@Example.com")).toEqual({ ok: true, message: "Done: this account is now an admin. It signs in with Google only." });
    const after = await state();
    expect(after.admins).toEqual(["verified"]);
    expect(after.audit).toEqual([{ action: "admin.grant", actor_id: null, target_type: "user", target_id: "verified", metadata_json: "{}" }]);
    expect(await grant("verified@example.com")).toMatchObject({ ok: true, message: expect.stringContaining("already an admin") });
    expect(await state()).toEqual(after);
  });

  it("--revoke takes the flag and that account's sessions, nobody else's, with an audit row; a second run changes nothing (M28)", async () => {
    await insertTestUser({ db, id: "other", emailVerified: true });
    for (const id of ["verified", "other"]) await grant(`${id}@example.com`);
    await db.insert(session).values([signInRow("verified"), signInRow("verified"), signInRow("other")]);
    expect(await revoke("Verified@example.com")).toMatchObject({ ok: true, message: expect.stringContaining("no longer an admin") });
    const after = await state();
    expect(after.admins).toEqual(["other"]);
    expect(after.audit.at(-1)).toEqual({ action: "admin.revoke", actor_id: null, target_type: "user", target_id: "verified", metadata_json: "{}" });
    expect((await db.select({ userId: session.userId }).from(session).all())).toEqual([{ userId: "other" }]);

    // Not an admin: the sessions stay.
    await db.insert(session).values(signInRow("verified"));
    expect(await revoke("verified@example.com")).toMatchObject({ ok: true, message: expect.stringContaining("wasn't an admin") });
    expect(await revoke("nobody@example.com")).toMatchObject({ ok: false });
    expect(await db.$count(session)).toBe(2);
    expect(await state()).toEqual(after);
  });

  it("refuses a suspended account, which couldn't sign in (M28)", async () => {
    await db.update(user).set({ suspendedAt: new Date(), suspendedReason: "Spam", suspendedBy: "admin" });
    expect(await grant("verified@example.com")).toMatchObject({ ok: false, message: expect.stringContaining("suspended") });
    expect(await state()).toEqual({ admins: [], audit: [] });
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
    for (const name of ["local", "staging", "production"]) expect(checkedEnvironment(name)).toBe(name);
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

  it("only the dev server lets an admin use a password (decision 0087)", () => {
    const uses = files.flatMap((file) => codeOf(file).match(/allowAdminPassword:.*/g) ?? []);
    expect(uses.map((use) => use.trim())).toEqual(["allowAdminPassword: import.meta.dev,"]);
  });

  it("no server code writes is_admin, the dev seed included (M28)", () => {
    const writers = files.filter((file) => /\.set\(\{[^}]*isAdmin|\.values\(\{[^}]*isAdmin|set: \{[^}]*isAdmin|is_admin\s*=/.test(codeOf(file)));
    expect(writers.map((file) => file.slice(ROOT.length + 1))).toEqual([]);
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
