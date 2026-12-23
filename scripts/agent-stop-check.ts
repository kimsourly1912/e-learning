// The Claude Code Stop hook (.claude/settings.json, decision 0081): when a session has changed files, it runs eslint on
// the changed code and the fast tests that read files from disk, which `vitest related` can't find. Exit 2 sends the
// failures back to the agent (https://code.claude.com/docs/en/hooks). It blocks only on a failed check, once per stop:
// a tool or git that can't run is reported and let through, because the full check is CI (decision 0069).
//   node scripts/agent-stop-check.ts
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const BASE_BRANCH = "origin/main";
const CODE_FILE = /\.(?:ts|mts|cts|js|mjs|cjs|vue)$/;
// Run with Node itself: `pnpm` is `pnpm.cmd` on Windows, which can't be spawned without a shell.
const BIN = { lint: "node_modules/eslint/bin/eslint.js", tests: "node_modules/vitest/vitest.mjs" };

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

/** The hook's JSON input. True after this hook already sent the agent back, so it doesn't do it twice. */
export function parseStopHookActive(input: string) {
  try {
    return JSON.parse(input)?.stop_hook_active === true;
  } catch {
    return false;
  }
}

/** Vitest's JSON report. No report, or none that names a failure, means the run itself broke. */
export function reportsFailedTests(report: string | null) {
  if (!report) return false;
  try {
    const { numFailedTests, numFailedTestSuites } = JSON.parse(report);
    return numFailedTests > 0 || numFailedTestSuites > 0;
  } catch {
    return false;
  }
}

export interface ToolResult {
  kind: keyof typeof BIN;
  /** Null when the process was killed or never started. */
  status: number | null;
  spawnError?: boolean;
  /** Vitest's JSON report; tests only, because Vitest exits 1 for a broken config too. */
  report?: string | null;
}

/** ESLint exits 1 for lint errors and 2 for a crash or a bad config. */
export function toolOutcome(result: ToolResult) {
  const { kind, status, spawnError, report = null } = result;
  if (spawnError) return "broken";
  if (status === 0) return "passed";
  if (status !== 1) return "broken";
  return kind === "lint" || reportsFailedTests(report) ? "failed" : "broken";
}

interface RunToolOptions {
  kind: keyof typeof BIN;
  args: string[];
  /** Where the tool writes its report, if it writes one. */
  reportFile?: string;
}

/** The output of a failed check, else null. A tool that can't run is one line on stderr and no failure. */
function runTool(options: RunToolOptions) {
  const { kind, args, reportFile } = options;
  const bin = join(ROOT, BIN[kind]);
  if (!existsSync(bin)) {
    console.error(`Stop check skipped ${kind}: ${BIN[kind]} is missing (run pnpm install).`);
    return null;
  }
  const result = spawnSync(process.execPath, [bin, ...args], {
    cwd: ROOT,
    encoding: "utf8",
    env: { ...process.env, FORCE_COLOR: "0" },
    maxBuffer: 64 * 1024 * 1024,
  });
  const report = reportFile && existsSync(reportFile) ? readFileSync(reportFile, "utf8") : null;
  const outcome = toolOutcome({ kind, status: result.status, spawnError: Boolean(result.error), report });
  if (outcome === "broken") {
    console.error(`Stop check skipped ${kind}: it could not run (exit ${result.status}). CI checks it.`);
  }
  if (outcome !== "failed") return null;
  const output = `${result.stdout}${result.stderr}`;
  // The end holds the summary; a long log would only fill the agent's context.
  return `$ node ${BIN[kind]} ${args.join(" ")}\n${output.trimEnd().split("\n").slice(-60).join("\n")}`;
}

function runTests(files: string[]) {
  const directory = mkdtempSync(join(tmpdir(), "stop-check-"));
  const reportFile = join(directory, "vitest.json");
  const args = ["run", "--project", "unit", ...files];
  args.push("--reporter=default", "--reporter=json", `--outputFile.json=${reportFile}`);
  try {
    return runTool({ kind: "tests", args, reportFile });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function readHookInput() {
  // Run by hand there is no input to wait for.
  if (process.stdin.isTTY) return "";
  try {
    return readFileSync(0, "utf8");
  } catch {
    return "";
  }
}

function main() {
  if (parseStopHookActive(readHookInput())) return;
  let changed: string[];
  try {
    changed = changedFiles();
  } catch (error) {
    const reason = error instanceof Error ? error.message.split("\n")[0] : String(error);
    console.error(`Stop check skipped: ${reason}`);
    return;
  }
  const { lint, tests } = pickChecks({ changed, exists: (path) => existsSync(join(ROOT, path)) });
  const failures = [
    lint.length > 0 ? runTool({ kind: "lint", args: ["--no-warn-ignored", ...lint] }) : null,
    tests.length > 0 ? runTests(tests) : null,
  ].filter(Boolean);
  if (failures.length === 0) return;
  console.error(`Stop check failed (scripts/agent-stop-check.ts). Fix it before you finish.\n\n${failures.join("\n\n")}`);
  process.exitCode = 2;
}

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) main();
