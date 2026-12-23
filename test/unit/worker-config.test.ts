import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { checkBackupConfig, checkBackupKey, checkDeployValues, readJsonc } from "../../scripts/worker-config.ts";
import { createBackupKeyPair } from "../../server/backup/tests/keys.ts";
import type { WorkerConfig } from "../../scripts/worker-config.ts";

const ROOT = resolve(import.meta.dirname, "../..");
const app = readJsonc(resolve(ROOT, "wrangler.jsonc"));
const backup = readJsonc(resolve(ROOT, "wrangler.backup.jsonc"));
const KEY_PROBLEM = "BACKUP_PUBLIC_KEY is not set to an RSA public key";
const FAKE_KEY = "A".repeat(550);

const ready: WorkerConfig = {
  d1_databases: [{ binding: "DB", database_id: "559f1cb2-6f44-44a6-8925-ecaa420b1063" }],
  r2_buckets: [{ binding: "BLOB", bucket_name: "files" }],
  vars: { NUXT_PUBLIC_SITE_URL: "https://learn.angder.app", NUXT_PUBLIC_TURNSTILE_SITE_KEY: "0x4AAA", NUXT_SEARCH_INDEXING: "true" },
};

describe("author applications", () => {
  it("are open on staging and closed in production until launch (docs/launch.md)", () => {
    expect(app.env?.staging?.vars?.AUTHOR_APPLICATIONS_OPEN).toBe("true");
    expect(app.env?.production?.vars?.AUTHOR_APPLICATIONS_OPEN).toBe("false");
  });
});

describe("checkDeployValues", () => {
  it("passes a filled-in production config", () => {
    expect(checkDeployValues({ environment: "production", source: ready })).toEqual([]);
  });

  it("stops a deploy while a placeholder is left", () => {
    const placeholder: WorkerConfig = {
      ...ready,
      d1_databases: [{ binding: "DB", database_id: "00000000-0000-0000-0000-000000000000" }],
      vars: { ...ready.vars, NUXT_PUBLIC_TURNSTILE_SITE_KEY: "", NUXT_PUBLIC_ADSENSE_CLIENT: "pub-123" },
    };
    expect(checkDeployValues({ environment: "production", source: placeholder })).toEqual([
      "D1 database_id is still the placeholder",
      "NUXT_PUBLIC_TURNSTILE_SITE_KEY is empty",
      "NUXT_PUBLIC_ADSENSE_CLIENT must be empty or ca-pub- and 16 digits",
    ]);
  });

  it("accepts an empty or 10 digit ad unit id and refuses anything else", () => {
    expect(checkDeployValues({
      environment: "production",
      source: { ...ready, vars: { ...ready.vars, NUXT_PUBLIC_ADSENSE_SLOT: "1234567890" } },
    })).toEqual([]);
    expect(checkDeployValues({
      environment: "production",
      source: { ...ready, vars: { ...ready.vars, NUXT_PUBLIC_ADSENSE_SLOT: "" } },
    })).toEqual([]);
    expect(checkDeployValues({
      environment: "production",
      source: { ...ready, vars: { ...ready.vars, NUXT_PUBLIC_ADSENSE_SLOT: "12345" } },
    })).toEqual([
      "NUXT_PUBLIC_ADSENSE_SLOT must be empty or 10 digits",
    ]);
  });

  it("opens only production to search engines", () => {
    expect(checkDeployValues({
      environment: "production",
      source: { ...ready, vars: { ...ready.vars, NUXT_SEARCH_INDEXING: "" } },
    })).toEqual([
      'production must set NUXT_SEARCH_INDEXING to "true"',
    ]);
    expect(checkDeployValues({ environment: "staging", source: ready })).toEqual(["staging must not set NUXT_SEARCH_INDEXING: only production is indexed"]);
  });
});

describe("checkBackupConfig", () => {
  const good: WorkerConfig = {
    d1_databases: ready.d1_databases,
    r2_buckets: [{ binding: "BACKUPS", bucket_name: "backups" }],
    triggers: { crons: ["0 20 * * *"] },
    vars: { BACKUP_PUBLIC_KEY: FAKE_KEY },
  };

  it("passes a backup that reads the app's database into its own bucket", () => {
    expect(checkBackupConfig({ backup: good, app: ready })).toEqual([]);
  });

  it("catches another database, a shared bucket, no cron and a placeholder key", () => {
    expect(
      checkBackupConfig({
        backup: {
          d1_databases: [{ binding: "DB", database_id: "other" }],
          r2_buckets: [{ binding: "BACKUPS", bucket_name: "files" }],
          vars: { BACKUP_PUBLIC_KEY: "REPLACE_WITH_BACKUP_PUBLIC_KEY_PEM" },
        },
        app: ready,
      }),
    ).toEqual([
      "backup D1 is not the app's database",
      "backups must go to their own bucket",
      "backup has no cron",
      KEY_PROBLEM,
    ]);
    expect(checkBackupConfig({ backup: undefined, app: ready })).toEqual(["wrangler.backup.jsonc has no such environment"]);
  });
});

describe("the real configs", () => {
  it.each(["staging", "production"])("%s: the backup Worker reads the app's database into its own bucket", (environment) => {
    const problems = checkBackupConfig({ backup: backup.env[environment], app: app.env[environment]! }).filter((problem) => problem !== KEY_PROBLEM);
    expect(problems).toEqual([]);
  });

  it("staging is ready to deploy and never indexed", () => {
    expect(checkDeployValues({ environment: "staging", source: app.env.staging! })).toEqual([]);
  });

  it("production differs from staging only by the values the owner fills in", () => {
    const problems = checkDeployValues({ environment: "production", source: app.env.production! });
    for (const problem of problems) {
      expect(["D1 database_id is still the placeholder", "NUXT_PUBLIC_TURNSTILE_SITE_KEY is empty"]).toContain(problem);
    }
    const staging = app.env.staging!;
    const production = app.env.production!;
    expect(production.ratelimits?.map((limit) => [limit.name, (limit as { simple?: unknown }).simple])).toEqual(
      staging.ratelimits?.map((limit) => [limit.name, (limit as { simple?: unknown }).simple]),
    );
    const namespaces = [...(staging.ratelimits ?? []), ...(production.ratelimits ?? [])].map((limit) => limit.namespace_id);
    expect(new Set(namespaces).size).toBe(namespaces.length);
    expect(production.triggers).toEqual(staging.triggers);
    expect(production.routes).toEqual([{ pattern: "learn.angder.app", custom_domain: true }]);
  });
});

describe("checkBackupKey", () => {
  it("passes an RSA public key of 3072 bits, as PEM or as its one-line body", async () => {
    const { publicKeyPem } = await createBackupKeyPair(3072);
    const body = publicKeyPem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
    expect(await checkBackupKey({ vars: { BACKUP_PUBLIC_KEY: publicKeyPem } })).toEqual([]);
    expect(await checkBackupKey({ vars: { BACKUP_PUBLIC_KEY: body } })).toEqual([]);
  });

  it("stops a key that the Worker couldn't use: text that only looks like one, a short key, the placeholder", async () => {
    const { publicKeyPem: shortKey } = await createBackupKeyPair(2048);
    for (const key of [FAKE_KEY, shortKey, "REPLACE_WITH_BACKUP_PUBLIC_KEY_PEM", ""]) {
      const problems = await checkBackupKey({ vars: { BACKUP_PUBLIC_KEY: key } });
      expect(problems, key.slice(0, 20)).toHaveLength(1);
      expect(problems[0]).toMatch(/^BACKUP_PUBLIC_KEY can't be used: /);
    }
  });
});
