// `pnpm admin:grant --env <staging|production> --email <address>`: makes an existing, verified account a platform admin
// (M27, decision 0067). Nothing else can set user.is_admin. Needs a Cloudflare login that may write the database.
import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";
import { newId } from "../server/utils/ids.ts";
import { adminGrantOutcome, adminGrantSql, checkedEmail, checkedEnvironment } from "./admin-grant-sql.ts";

try {
  const { values } = parseArgs({ options: { env: { type: "string" }, email: { type: "string" } } });
  const environment = checkedEnvironment(values.env);
  const email = checkedEmail(values.email);
  const sql = adminGrantSql({ email, auditId: newId(), now: Date.now() }).join(" ");
  // No shell: the arguments go to wrangler as they are.
  const output = execFileSync(
    "pnpm",
    ["exec", "wrangler", "d1", "execute", "DB", "--env", environment, "--remote", "--yes", "--json", "--command", sql],
    { encoding: "utf8", stdio: ["inherit", "pipe", "inherit"] },
  );
  const results = JSON.parse(output.slice(output.search(/^\[/m))) as { results: { verified: number; admin: number; changed: number }[] }[];
  const { ok, message } = adminGrantOutcome(results.at(-1)?.results ?? []);
  console.log(`${environment}: ${message}`);
  if (!ok) process.exitCode = 1;
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
