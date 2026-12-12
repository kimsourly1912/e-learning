// Checks the Worker config a build wrote (.output/server/wrangler.json) against the environment's section in
// wrangler.jsonc: a binding or cron lost in the build would fail quietly in production (no rate limit, no
// email, a job that never runs). CI runs it after the staging build:
//   node scripts/check-worker-config.ts staging
import { readFileSync } from "node:fs";
import ts from "typescript";

interface WorkerConfig {
  name?: string;
  d1_databases?: { binding: string; database_id: string }[];
  ratelimits?: { name: string; namespace_id: string }[];
  send_email?: { name: string }[];
  triggers?: { crons?: string[] };
  vars?: Record<string, string>;
}

const REQUIRED_RATE_LIMITS = ["RATE_LIMIT_RPC", "RATE_LIMIT_QUIZ", "RATE_LIMIT_EXAM", "RATE_LIMIT_REPORT", "RATE_LIMIT_AUTH"];

function readJsonc(path: string) {
  const { config, error } = ts.parseConfigFileTextToJson(path, readFileSync(path, "utf8"));
  if (error) throw new Error(`${path}: ${String(error.messageText)}`);
  return config as { env: Record<string, WorkerConfig> };
}

export function checkWorkerConfig(built: WorkerConfig, source: WorkerConfig) {
  const problems: string[] = [];
  if (built.name !== source.name) problems.push(`name is ${built.name}, expected ${source.name}`);

  const db = built.d1_databases?.find((entry) => entry.binding === "DB");
  const sourceDb = source.d1_databases?.find((entry) => entry.binding === "DB");
  if (!db) problems.push("D1 binding DB is missing");
  else if (db.database_id !== sourceDb?.database_id) problems.push("D1 binding DB points at another database");

  for (const name of REQUIRED_RATE_LIMITS) {
    if (!built.ratelimits?.some((entry) => entry.name === name)) problems.push(`rate limiter ${name} is missing`);
  }
  if (!built.send_email?.some((entry) => entry.name === "EMAIL")) problems.push("send_email binding EMAIL is missing");

  const crons = [...(built.triggers?.crons ?? [])].sort();
  const expectedCrons = [...(source.triggers?.crons ?? [])].sort();
  if (crons.length === 0) problems.push("no crons: scheduled jobs would never run");
  if (JSON.stringify(crons) !== JSON.stringify(expectedCrons)) {
    problems.push(`crons are ${JSON.stringify(crons)}, expected ${JSON.stringify(expectedCrons)}`);
  }

  if (built.vars?.NUXT_PUBLIC_SITE_URL !== source.vars?.NUXT_PUBLIC_SITE_URL) problems.push("NUXT_PUBLIC_SITE_URL differs");
  return problems;
}

const environment = process.argv[2];
if (environment) {
  const source = readJsonc("wrangler.jsonc").env[environment];
  if (!source) throw new Error(`No environment "${environment}" in wrangler.jsonc`);
  const built = JSON.parse(readFileSync(".output/server/wrangler.json", "utf8")) as WorkerConfig;
  const problems = checkWorkerConfig(built, source);
  if (problems.length > 0) {
    console.error(`Built Worker config for ${environment} is wrong:\n- ${problems.join("\n- ")}`);
    process.exit(1);
  }
  console.log(`Built Worker config for ${environment}: DB, rate limiters, EMAIL and crons present.`);
}
