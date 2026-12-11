import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { SCHEDULED_TASKS } from "#server/scheduled-tasks";

// Nitro runs the tasks for a cron only if Cloudflare fires that cron, and Cloudflare fires only the
// crons in wrangler.jsonc. A cron in one list but not the other is a job that silently never runs.

interface WranglerEnv {
  triggers?: { crons?: string[] };
}

function readWranglerConfig() {
  const path = resolve(import.meta.dirname, "../../wrangler.jsonc");
  const { config, error } = ts.parseConfigFileTextToJson(path, readFileSync(path, "utf8"));
  if (error) throw new Error(String(error.messageText));
  return config as { triggers?: WranglerEnv["triggers"]; env: Record<string, WranglerEnv> };
}

describe("scheduled tasks", () => {
  const config = readWranglerConfig();
  const expected = Object.keys(SCHEDULED_TASKS).sort();

  it.each(["staging", "production"])("%s fires exactly the crons in SCHEDULED_TASKS", (name) => {
    const crons = [...(config.env[name]?.triggers?.crons ?? [])].sort();
    expect(crons).toEqual(expected);
  });

  it("every cron names at least one task", () => {
    for (const tasks of Object.values(SCHEDULED_TASKS)) expect(tasks.length).toBeGreaterThan(0);
  });
});
