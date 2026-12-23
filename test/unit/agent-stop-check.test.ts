import { describe, expect, it } from "vitest";
import { FILE_TESTS, parseStopHookActive, pickChecks, toolOutcome } from "../../scripts/agent-stop-check.ts";

const everything = () => true;

describe("the Stop hook's file picking", () => {
  it("runs nothing when nothing changed", () => {
    expect(pickChecks({ changed: [], exists: everything })).toEqual({ lint: [], tests: [] });
  });

  it("lints the changed code files only, and runs the file-reading tests", () => {
    const changed = ["app/a.vue", "server/b.ts", "scripts/c.mjs", "eslint.config.mjs", "docs/d.md", "x.sql", "app/a.vue"];
    expect(pickChecks({ changed, exists: everything })).toEqual({
      lint: ["app/a.vue", "server/b.ts", "scripts/c.mjs", "eslint.config.mjs"],
      tests: FILE_TESTS,
    });
  });

  it("runs the tests for a docs or SQL change too, with nothing to lint", () => {
    expect(pickChecks({ changed: ["docs/d.md"], exists: everything })).toEqual({ lint: [], tests: FILE_TESTS });
  });

  it("leaves a deleted file out of lint, and a test that doesn't exist out of the run", () => {
    const gone = new Set(["server/gone.ts", "test/unit/migrations.test.ts"]);
    const picked = pickChecks({ changed: ["server/gone.ts"], exists: (path) => !gone.has(path) });
    expect(picked).toEqual({ lint: [], tests: FILE_TESTS.filter((path) => !gone.has(path)) });
  });
});

describe("the Stop hook's input", () => {
  it.each([
    ['{"stop_hook_active":true}', true],
    ['{"stop_hook_active":false}', false],
    ['{"session_id":"a"}', false],
    ["not json", false],
    ["null", false],
    ["", false],
  ])("reads stop_hook_active from %j as %s", (input, expected) => {
    expect(parseStopHookActive(input)).toBe(expected);
  });
});

describe("when the Stop hook blocks", () => {
  const failedTest = '{"numFailedTests":1,"numFailedTestSuites":1}';
  const failedImport = '{"numFailedTests":0,"numFailedTestSuites":1}';
  const nothingFailed = '{"numFailedTests":0,"numFailedTestSuites":0}';

  it("blocks on lint errors, a failed test and a test file that can't be imported", () => {
    expect(toolOutcome({ kind: "lint", status: 1 })).toBe("failed");
    expect(toolOutcome({ kind: "tests", status: 1, report: failedTest })).toBe("failed");
    expect(toolOutcome({ kind: "tests", status: 1, report: failedImport })).toBe("failed");
  });

  it("passes a clean run", () => {
    expect(toolOutcome({ kind: "lint", status: 0 })).toBe("passed");
    expect(toolOutcome({ kind: "tests", status: 0, report: nothingFailed })).toBe("passed");
  });

  it("does not block when the tool could not run", () => {
    expect(toolOutcome({ kind: "lint", status: null, spawnError: true })).toBe("broken");
    expect(toolOutcome({ kind: "lint", status: 2 })).toBe("broken");
    expect(toolOutcome({ kind: "tests", status: null })).toBe("broken");
    expect(toolOutcome({ kind: "tests", status: 1, report: null })).toBe("broken");
    expect(toolOutcome({ kind: "tests", status: 1, report: "{" })).toBe("broken");
    expect(toolOutcome({ kind: "tests", status: 1, report: nothingFailed })).toBe("broken");
  });
});
