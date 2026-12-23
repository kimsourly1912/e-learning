// `pnpm admin:grant --env <local|staging|production> --email <address> [--revoke]`: makes an existing, verified account a
// platform admin (M27, decision 0067), or with --revoke takes it back and signs the account out (M28, decision 0068).
// Nothing else can set user.is_admin. Staging and production need a Cloudflare login that may write the database; local
// is the database of `pnpm dev`.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import { wranglerCommand } from "../server/db/wrangler-command.ts";
import { newId } from "../server/utils/ids.ts";
import {
  adminGrantArgs,
  adminGrantOutcome,
  adminGrantSql,
  adminRevokeOutcome,
  adminRevokeSql,
  checkedEmail,
  checkedEnvironment,
  LOCAL_DB_FILE,
} from "./admin-grant-sql.ts";
import type { AdminGrantEnvironment, AdminGrantRow } from "./admin-grant-sql.ts";

function runLocally(statements: string[]) {
  if (!existsSync(LOCAL_DB_FILE)) throw new Error(`There is no local database (${LOCAL_DB_FILE}). Start \`pnpm dev\` once, from the project folder.`);
  const db = new DatabaseSync(LOCAL_DB_FILE);
  try {
    // The dev server may hold the write lock for a moment.
    db.exec("pragma busy_timeout = 5000");
    db.exec(`begin immediate; ${statements.slice(0, -1).join(" ")} commit;`);
    return db.prepare(statements.at(-1)!).all() as unknown as AdminGrantRow[];
  } finally {
    // Closing rolls back what a failed statement left open.
    db.close();
  }
}

interface RunRemotelyOptions {
  environment: Exclude<AdminGrantEnvironment, "local">;
  statements: string[];
}

function runRemotely(options: RunRemotelyOptions) {
  const { environment, statements } = options;
  // No shell: the arguments go to wrangler as they are.
  const wrangler = wranglerCommand(adminGrantArgs({ environment, sql: statements.join(" ") }));
  const output = execFileSync(wrangler.file, wrangler.args, { encoding: "utf8", stdio: ["inherit", "pipe", "inherit"] });
  const results = JSON.parse(output.slice(output.search(/^\[/m))) as { results: AdminGrantRow[] }[];
  return results.at(-1)?.results ?? [];
}

try {
  const { values } = parseArgs({ options: { env: { type: "string" }, email: { type: "string" }, revoke: { type: "boolean", default: false } } });
  const environment = checkedEnvironment(values.env);
  const sqlOptions = { email: checkedEmail(values.email), auditId: newId(), now: Date.now() };
  const statements = values.revoke ? adminRevokeSql(sqlOptions) : adminGrantSql(sqlOptions);
  const rows = environment === "local" ? runLocally(statements) : runRemotely({ environment, statements });
  const { ok, message } = values.revoke ? adminRevokeOutcome(rows) : adminGrantOutcome(rows);
  console.log(`${environment}: ${message}`);
  if (!ok) process.exitCode = 1;
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
