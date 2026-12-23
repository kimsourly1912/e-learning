import { describe, expect, it } from "vitest";
import { checkWorkerStart, START_LIMIT_BYTES } from "../../scripts/worker-start.ts";

// The check CI runs on the real build (scripts/check-worker-start.ts), on small made-up builds.

const config = { no_bundle: true, rules: [{ type: "ESModule", globs: ["**/*.mjs"] }] };
const big = `export const data = "${"x".repeat(START_LIMIT_BYTES)}";`;

/** A server whose middleware chunk holds `code` and can reach the big file. */
function build(code: string) {
  return new Map([
    ["index.mjs", 'import { handler } from "./chunks/nitro.mjs";\nexport default handler;'],
    ["chunks/nitro.mjs", code],
    ["chunks/big.mjs", big],
  ]);
}

describe("checkWorkerStart", () => {
  it("passes a small graph and counts each file once", () => {
    const files = new Map([
      ["index.mjs", 'import "./chunks/a.mjs";\nimport "./chunks/b.mjs";'],
      ["chunks/a.mjs", 'import "./b.mjs";'],
      ["chunks/b.mjs", 'import "../index.mjs";\nimport "node:path";'],
    ]);
    const bytes = [...files.values()].join("").length;
    expect(checkWorkerStart({ config, files })).toEqual({ bytes, problems: [] });
  });

  it.each([
    'import { data } from "./big.mjs";',
    'import "./big.mjs";',
    'export { data } from "./big.mjs";',
    'export * from "./big.mjs";',
  ])("fails when a big file comes with %s", (code) => {
    const { problems } = checkWorkerStart({ config, files: build(code) });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain("chunks/big.mjs (1024 KiB)");
    expect(problems[0]).toContain("await import()");
  });

  it("passes when the big file is only behind import()", () => {
    const files = build('export const handler = async () => (await import("./big.mjs")).data;');
    expect(checkWorkerStart({ config, files }).problems).toEqual([]);
  });

  it("ignores text that only looks like an import", () => {
    const files = build('// import "./big.mjs";\nexport const hint = \'import "./big.mjs"\';\nexport const other = `\nimport x from "./gone.mjs";\n`;');
    expect(checkWorkerStart({ config, files }).problems).toEqual([]);
  });

  it("fails without no_bundle, the ESModule rule or the entry", () => {
    const files = build("export const handler = 1;");
    expect(checkWorkerStart({ config: { rules: config.rules }, files }).problems).toEqual([expect.stringContaining("no_bundle")]);
    expect(checkWorkerStart({ config: { no_bundle: true }, files }).problems).toEqual([expect.stringContaining("ESModule")]);
    expect(checkWorkerStart({ config, files: new Map() }).problems).toEqual([expect.stringContaining("index.mjs")]);
  });
});
