// Checks of the Worker configs, used by scripts/check-worker-config.ts before a deploy (CI and the deploy workflows)
// and by test/unit/worker-config.test.ts. Pure: they take parsed configs and return the problems found.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { importPublicKey } from "../server/backup/backup-crypto.ts";

export interface WorkerConfig {
  name?: string;
  routes?: { pattern: string; custom_domain?: boolean }[];
  d1_databases?: { binding: string; database_id: string }[];
  r2_buckets?: { binding: string; bucket_name: string }[];
  ratelimits?: { name: string; namespace_id: string; simple?: { limit: number; period: number } }[];
  send_email?: { name: string }[];
  triggers?: { crons?: string[] };
  vars?: Record<string, string>;
}

export interface WranglerFile {
  env: Record<string, WorkerConfig>;
}

const REQUIRED_RATE_LIMITS = ["RATE_LIMIT_RPC", "RATE_LIMIT_QUIZ", "RATE_LIMIT_EXAM", "RATE_LIMIT_REPORT", "RATE_LIMIT_AUTH", "RATE_LIMIT_FORMAT", "RATE_LIMIT_COURSE_FORMAT", "RATE_LIMIT_API", "RATE_LIMIT_APPLY", "RATE_LIMIT_DEVICE", "RATE_LIMIT_DEVICE_APPROVE", "RATE_LIMIT_AUTH_OTHER", "RATE_LIMIT_ACCOUNT"];
const PLACEHOLDER_DATABASE_ID = "00000000-0000-0000-0000-000000000000";
const ADSENSE_CLIENT_RE = /^ca-pub-\d{16}$/;
const ADSENSE_SLOT_RE = /^\d{10}$/;

export function readJsonc(path: string) {
  const { config, error } = ts.parseConfigFileTextToJson(path, readFileSync(path, "utf8"));
  if (error) throw new Error(`${path}: ${String(error.messageText)}`);
  return config as WranglerFile;
}

/** The production site address in wrangler.jsonc, without a trailing slash (the lesson format files link to it). */
export function productionSiteUrl() {
  const url = readJsonc(fileURLToPath(new URL("../wrangler.jsonc", import.meta.url))).env.production?.vars?.NUXT_PUBLIC_SITE_URL;
  if (!url) throw new Error("wrangler.jsonc has no production NUXT_PUBLIC_SITE_URL");
  return url.replace(/\/+$/, "");
}

/** Calls a minute that production's rate limiter `name` allows, from wrangler.jsonc (the lesson format files state it). */
export function productionCallsPerMinute(options: { name: string }) {
  const { name } = options;
  const limiter = readJsonc(fileURLToPath(new URL("../wrangler.jsonc", import.meta.url))).env.production?.ratelimits
    ?.find((entry) => entry.name === name)?.simple;
  if (!limiter) throw new Error(`wrangler.jsonc has no production ${name}`);
  return Math.round((limiter.limit * 60) / limiter.period);
}

function databaseId(config: WorkerConfig) {
  return config.d1_databases?.find((entry) => entry.binding === "DB")?.database_id;
}

interface CheckWorkerConfigOptions {
  built: WorkerConfig;
  source: WorkerConfig;
}

/** The build (.output/server/wrangler.json) kept every binding, cron and var of the environment's source config. */
export function checkWorkerConfig(options: CheckWorkerConfigOptions) {
  const { built, source } = options;
  const problems: string[] = [];
  if (built.name !== source.name) problems.push(`name is ${built.name}, expected ${source.name}`);

  const db = databaseId(built);
  if (!db) problems.push("D1 binding DB is missing");
  else if (db !== databaseId(source)) problems.push("D1 binding DB points at another database");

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

  for (const name of ["NUXT_PUBLIC_SITE_URL", "NUXT_SEARCH_INDEXING", "NUXT_PUBLIC_ADSENSE_CLIENT", "NUXT_PUBLIC_ADSENSE_SLOT", "AUTHOR_APPLICATIONS_OPEN"]) {
    if (built.vars?.[name] !== source.vars?.[name]) problems.push(`${name} differs`);
  }
  return problems;
}

interface CheckDeployValuesOptions {
  environment: string;
  source: WorkerConfig;
}

/**
 * The environment's source config is ready to deploy: no placeholder left, and only production is open to search
 * engines. Production gets its real values from the owner before launch (docs/launch.md).
 */
export function checkDeployValues(options: CheckDeployValuesOptions) {
  const { environment, source } = options;
  const problems: string[] = [];
  const db = databaseId(source);
  if (!db || db === PLACEHOLDER_DATABASE_ID) problems.push("D1 database_id is still the placeholder");
  if (!source.vars?.NUXT_PUBLIC_TURNSTILE_SITE_KEY) problems.push("NUXT_PUBLIC_TURNSTILE_SITE_KEY is empty");
  if (!source.vars?.NUXT_PUBLIC_SITE_URL?.startsWith("https://")) problems.push("NUXT_PUBLIC_SITE_URL is not https");

  const indexing = source.vars?.NUXT_SEARCH_INDEXING === "true";
  if (environment === "production" && !indexing) problems.push("production must set NUXT_SEARCH_INDEXING to \"true\"");
  if (environment !== "production" && source.vars?.NUXT_SEARCH_INDEXING !== undefined) {
    problems.push(`${environment} must not set NUXT_SEARCH_INDEXING: only production is indexed`);
  }

  const adsense = source.vars?.NUXT_PUBLIC_ADSENSE_CLIENT;
  if (adsense !== undefined && adsense !== "" && !ADSENSE_CLIENT_RE.test(adsense)) {
    problems.push("NUXT_PUBLIC_ADSENSE_CLIENT must be empty or ca-pub- and 16 digits");
  }
  const slot = source.vars?.NUXT_PUBLIC_ADSENSE_SLOT;
  if (slot !== undefined && slot !== "" && !ADSENSE_SLOT_RE.test(slot)) {
    problems.push("NUXT_PUBLIC_ADSENSE_SLOT must be empty or 10 digits");
  }
  return problems;
}

interface CheckBackupConfigOptions {
  backup: WorkerConfig | undefined;
  app: WorkerConfig;
}

/** The backup Worker's environment reads the app's database and writes to its own bucket, on a cron, with a real key. */
export function checkBackupConfig(options: CheckBackupConfigOptions) {
  const { backup, app } = options;
  if (!backup) return ["wrangler.backup.jsonc has no such environment"];
  const problems: string[] = [];
  if (databaseId(backup) !== databaseId(app)) problems.push("backup D1 is not the app's database");
  const bucket = backup.r2_buckets?.find((entry) => entry.binding === "BACKUPS")?.bucket_name;
  if (!bucket) problems.push("R2 binding BACKUPS is missing");
  else if (app.r2_buckets?.some((entry) => entry.bucket_name === bucket)) problems.push("backups must go to their own bucket");
  if ((backup.triggers?.crons ?? []).length === 0) problems.push("backup has no cron");
  const key = backup.vars?.BACKUP_PUBLIC_KEY ?? "";
  if (key.includes("REPLACE") || !/^[A-Za-z0-9+/=\s-]+$/.test(key) || key.replace(/[^A-Za-z0-9+/]/g, "").length < 400) {
    problems.push("BACKUP_PUBLIC_KEY is not set to an RSA public key");
  }
  return problems;
}

/**
 * The backup Worker's BACKUP_PUBLIC_KEY loads the way the Worker loads it: an RSA-OAEP public key of at least 3072 bits.
 * checkBackupConfig only looks at the text, so a wrong or cut-off key would pass it, then every nightly backup would fail
 * while the 30-day clean-up keeps deleting the old ones (decision 0038), and after 30 days none would be left.
 */
export async function checkBackupKey(backup: WorkerConfig | undefined) {
  try {
    await importPublicKey(backup?.vars?.BACKUP_PUBLIC_KEY ?? "");
    return [];
  } catch (error) {
    return [`BACKUP_PUBLIC_KEY can't be used: ${error instanceof Error ? error.message : String(error)}`];
  }
}
