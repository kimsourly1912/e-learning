import { describe, expect, it } from "vitest";
import { FILE_TESTS, pickChecks } from "../../scripts/agent-stop-check.ts";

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
