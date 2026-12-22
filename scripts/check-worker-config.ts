// Checks the configs before a deploy (checks in scripts/worker-config.ts):
// - the Worker config a build wrote (.output/server/wrangler.json) against the environment's section in wrangler.jsonc:
//   a binding or cron lost in the build would fail quietly (no rate limit, no email, a job that never runs);
// - with --deploy: no placeholder is left in that environment, and its backup Worker (wrangler.backup.jsonc) reads the
//   same database and has its own bucket and a key that loads as an RSA public key of at least 3072 bits. The deploy
//   workflows use it; CI checks the build only.
//   node scripts/check-worker-config.ts staging
//   node scripts/check-worker-config.ts production --deploy
import { readFileSync } from "node:fs";
import { checkBackupConfig, checkBackupKey, checkDeployValues, checkWorkerConfig, readJsonc } from "./worker-config.ts";
import type { WorkerConfig } from "./worker-config.ts";

const [environment, flag] = process.argv.slice(2);
if (!environment) throw new Error("Usage: node scripts/check-worker-config.ts <environment> [--deploy]");

const source = readJsonc("wrangler.jsonc").env[environment];
if (!source) throw new Error(`No environment "${environment}" in wrangler.jsonc`);
const built = JSON.parse(readFileSync(".output/server/wrangler.json", "utf8")) as WorkerConfig;

const problems = checkWorkerConfig({ built, source });
if (flag === "--deploy") {
  problems.push(...checkDeployValues({ environment, source }));
  const backup = readJsonc("wrangler.backup.jsonc").env[environment];
  problems.push(...checkBackupConfig({ backup, app: source }).map((p) => `backup: ${p}`));
  // Loads the key as the Worker will, so a wrong key stops the deploy instead of failing every night.
  problems.push(...(await checkBackupKey(backup)).map((p) => `backup: ${p}`));
}
if (problems.length > 0) {
  console.error(`Worker config for ${environment} is wrong:\n- ${problems.join("\n- ")}`);
  process.exit(1);
}
console.log(`Worker config for ${environment}: bindings, rate limiters, EMAIL and crons present${flag === "--deploy" ? ", ready to deploy" : ""}.`);
