// The Claude Code Stop hook (.claude/settings.json, decision 0081): when a session has changed files, it runs eslint on
// the changed code and the fast tests that read files from disk, which `vitest related` can't find. Exit 2 sends the
// failures back to the agent (https://code.claude.com/docs/en/hooks). Not the full check: that is CI (decision 0069).
//   node scripts/agent-stop-check.ts
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const BASE_BRANCH = "origin/main";
const CODE_FILE = /\.(?:ts|mts|cts|js|mjs|cjs|vue)$/;

export const FILE_TESTS = [
  "test/unit/architecture.test.ts",
  "test/unit/docs.test.ts",
  "test/unit/ui-standard.test.ts",
  "test/unit/contracts.test.ts",
  "test/unit/migrations.test.ts",
];

export interface PickChecksOptions {
  /** Paths from git, relative to the repository: changed, deleted and new. */
  changed: string[];
  exists: (path: string) => boolean;
}

/** What to run for these files: nothing when nothing changed. A deleted file is never linted, but still runs the tests. */
export function pickChecks(options: PickChecksOptions) {
  const { changed, exists } = options;
  if (changed.length === 0) return { lint: [], tests: [] };
  const lint = [...new Set(changed)].filter((path) => CODE_FILE.test(path) && exists(path));
  return { lint, tests: FILE_TESTS.filter(exists) };
}

function git(args: string[]) {
  const result = spawnSync("git", args, { cwd: ROOT, encoding: "utf8" });
  if (result.status !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
  return result.stdout;
}

/** Everything that differs from where this branch left main, committed or not, and files git doesn't track yet. */
function changedFiles() {
  const base = git(["merge-base", "HEAD", BASE_BRANCH]).trim();
  const tracked = git(["diff", "--name-only", "--no-renames", "-z", base]);
  const untracked = git(["ls-files", "--others", "--exclude-standard", "-z"]);
  return `${tracked}${untracked}`.split("\0").filter(Boolean);
}

/** The command's output when it failed, else null. */
function failureOf(args: string[]) {
  const result = spawnSync("pnpm", args, { cwd: ROOT, encoding: "utf8", env: { ...process.env, FORCE_COLOR: "0" } });
  if (result.status === 0) return null;
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}${result.error?.message ?? ""}`;
  // The end holds the summary; a long log would only fill the agent's context.
  return `$ pnpm ${args.join(" ")}\n${output.trimEnd().split("\n").slice(-60).join("\n")}`;
}

function main() {
  const { lint, tests } = pickChecks({ changed: changedFiles(), exists: (path) => existsSync(join(ROOT, path)) });
  const failures: string[] = [];
  if (lint.length > 0) {
    const failure = failureOf(["exec", "eslint", "--no-warn-ignored", ...lint]);
    if (failure) failures.push(failure);
  }
  if (tests.length > 0) {
    const failure = failureOf(["exec", "vitest", "run", "--project", "unit", ...tests]);
    if (failure) failures.push(failure);
  }
  if (failures.length === 0) return;
  console.error(`Stop check failed (scripts/agent-stop-check.ts). Fix it before you finish.\n\n${failures.join("\n\n")}`);
  process.exitCode = 2;
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) main();
