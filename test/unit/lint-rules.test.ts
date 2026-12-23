// The code rules of AGENTS.md are lint errors (decision 0070). A later config block can replace a rule's options for
// the same files without any warning, so each rule is run here on small pieces of code with the repository's config.
import { resolve } from "node:path";
import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");
const eslint = new ESLint({ cwd: ROOT });

const RULES = ["no-restricted-syntax", "no-restricted-imports", "import/consistent-type-specifier-style", "vue/max-lines-per-block"];

interface Code {
  /** Decides which config blocks apply. The file need not exist. */
  file: string;
  source: string;
}

/** The errors of the code and folder rules only, each as `rule: message`. */
async function errorsOf(code: Code) {
  const { file, source } = code;
  const [result] = await eslint.lintText(source, { filePath: resolve(ROOT, file) });
  const messages = result?.messages ?? [];
  expect(messages.filter((message) => message.fatal)).toEqual([]);
  return messages
    .filter((message) => RULES.includes(message.ruleId ?? "") && message.severity === 2)
    .map((message) => `${message.ruleId}: ${message.message}`);
}

const vue = (script: string) => `<script setup lang="ts">\n${script}\n</script>\n\n<template>\n  <div />\n</template>\n`;

const AREAS = ["app/utils/x.ts", "server/utils/x.ts", "shared/x.ts", "test/unit/x.test.ts", "scripts/x.ts"];

// Loading the Nuxt config takes a few seconds the first time.
describe("code rules as lint", { timeout: 60_000 }, () => {
  it.each([...AREAS, "app/x.vue"])("refuses a class, two parameters and an inline type import in %s", async (file) => {
    const wrap = (source: string) => (file.endsWith(".vue") ? vue(source) : source);
    const cases = [
      { source: "export class A {}", says: "No classes" },
      { source: "export const A = class {};", says: "No classes" },
      { source: "export function f(a: string, b: string) {\n  return a + b;\n}", says: "One input per function" },
      { source: "export function f({ a }: { a: string }) {\n  return a;\n}", says: "One input per function" },
      { source: "export function f({ a }: { a?: string } = {}) {\n  return a;\n}", says: "One input per function" },
      { source: "import { type A, b } from \"./x\";\nexport const c: A = b;", says: "own `import type` line" },
    ];
    for (const { source, says } of cases) {
      const errors = await errorsOf({ file, source: wrap(source) });
      expect(errors.join("\n"), source).toContain(says);
      expect(errors.every((error) => error.includes("AGENTS.md") || error.startsWith("import/")), source).toBe(true);
    }
  });

  it.each(["app/utils/x.ts", "app/x.vue", "server/utils/x.ts", "shared/x.ts"])("refuses a ../ import in %s", async (file) => {
    const wrap = (source: string) => (file.endsWith(".vue") ? vue(source) : source);
    const sources = [
      "import { a } from \"../a\";\nexport const b = a;",
      "import type { A } from \"../../a\";\nexport const b: A | null = null;",
      "export { a } from \"./c/../../a\";",
    ];
    // A .vue <script setup> can't export from another module.
    for (const source of file.endsWith(".vue") ? sources.slice(0, 2) : sources) {
      expect((await errorsOf({ file, source: wrap(source) })).join("\n"), source).toMatch(/^no-restricted-imports: .*No \.\.\/ imports.*AGENTS\.md/s);
    }
  });

  // no-restricted-imports doesn't look at these.
  const HIDDEN_PARENT_IMPORTS = [
    'export const a = await import("../a");',
    "export const a = await import(`../a`);",
    'export type A = import("../a").A;',
    'export type A = typeof import("../../a");',
    'vi.mock("../a");',
    'vi.mock("./b/../../a", () => ({}));',
    'vi.doMock("../a");',
    'export const a = await vi.importActual("../a");',
    'export const a = await vi.importActual<typeof import("./a")>("../a");',
  ];

  it.each(["app/utils/x.ts", "app/x.vue", "app/pages/x.vue", "server/utils/x.ts", "server/features/courses/tests/x.test.ts", "shared/x.ts"])(
    "refuses a ../ path in import(), an import type and vi.mock in %s",
    async (file) => {
      const wrap = (source: string) => (file.endsWith(".vue") ? vue(source.replace(/^export /, "")) : source);
      for (const source of HIDDEN_PARENT_IMPORTS) {
        expect((await errorsOf({ file, source: wrap(source) })).join("\n"), source).toMatch(/^no-restricted-syntax: No \.\.\/ imports.*AGENTS\.md/s);
      }
      const allowed = [
        'export const a = await import("./a");',
        'export type A = import("#shared/a").A;',
        'vi.mock("./a", () => ({ path: "../a" }));',
        'export const a = "../a";',
        'export const a = await import("./a..b");',
      ];
      for (const source of allowed) expect(await errorsOf({ file, source: wrap(source) }), source).toEqual([]);
    },
  );

  it.each(["scripts/x.ts", "test/unit/x.test.ts"])("allows them in %s", async (file) => {
    for (const source of HIDDEN_PARENT_IMPORTS) expect(await errorsOf({ file, source }), source).toEqual([]);
  });

  it("has the autofix for an inline type import", async () => {
    const fixing = new ESLint({ cwd: ROOT, fix: true });
    const [result] = await fixing.lintText("import { type A, b } from \"./x\";\nexport const c: A = b;\n", { filePath: resolve(ROOT, "server/utils/x.ts") });
    expect(result?.output).toContain("import type {A} from \"./x\";");
    expect(result?.output).not.toContain("{ type A");
  });

  it.each(AREAS)("allows one parameter, arrows with two, own-line types and ./ imports in %s", async (file) => {
    const source = [
      "import type { A } from \"./x\";",
      "import { b } from \"./x\";",
      "export function f(options: { a: A; b: string }) {",
      "  const { a } = options;",
      "  return [a, b].map((value, index) => `${index}${String(value)}`);",
      "}",
      "export const g = (left: string, right: string) => left + right;",
      "export const h = function (left: string, right: string) {\n  return left + right;\n};",
    ].join("\n");
    expect(await errorsOf({ file, source })).toEqual([]);
  });

  it.each(["scripts/x.ts", "test/unit/x.test.ts"])("allows ../ in %s, which Node runs without the aliases", async (file) => {
    expect(await errorsOf({ file, source: "import { a } from \"../a\";\nexport const b = a;" })).toEqual([]);
  });
});

// app/AGENTS.md: route files are thin, and a feature is reached through its index.ts.
describe("folder rules as lint", { timeout: 60_000 }, () => {
  const route = "app/pages/x.vue";
  const idRoute = "app/pages/courses/[courseId]/x.vue";
  const lessonRoute = "app/pages/author/courses/[id]/lessons/[lessonId].vue";

  interface Page {
    script?: string;
    /** Lines inside <template>. */
    lines?: number;
  }

  const page = (parts: Page) => {
    const { script = "", lines = 1 } = parts;
    const body = Array.from({ length: lines }, () => "  <div />").join("\n");
    return `<script setup lang="ts">\n${script}\n</script>\n\n<template>\n${body}\n</template>\n`;
  };

  it.each([route, idRoute])("passes a thin route file, %s", async (file) => {
    const script = [
      'import XPage from "~/features/catalog/components/XPage.vue";',
      'import { AuthCard } from "~/features/auth";',
      'definePageMeta({ layout: "default" });',
      'useSeoMeta({ title: "X" });',
    ].join("\n");
    expect(await errorsOf({ file, source: page({ script, lines: 25 }) })).toEqual([]);
  });

  it.each([route, idRoute, lessonRoute])("refuses work in %s", async (file) => {
    const cases = [
      "const a = ref(1);",
      "const rpc = useRpc();",
      "function save() {}",
      'import AuthCard from "~/features/auth/components/AuthCard.vue";',
      'import { saveFile } from "~/features/certificates/utils/save-file";',
      'import { manifest } from "~/features/lesson-format/utils/XPage.vue";',
      'import { openDocument } from "~/features/documents/editor";',
    ];
    for (const script of cases) {
      expect((await errorsOf({ file, source: page({ script }) })).join("\n"), script).toMatch(/app\/AGENTS\.md/);
    }
    expect((await errorsOf({ file, source: page({ lines: 26 }) })).join("\n")).toMatch(/^vue\/max-lines-per-block: /);
  });

  it.each(["app/features/catalog/components/X.vue", "app/features/catalog/utils/x.ts"])(
    "opens a feature's own files to %s, and other features only through their door",
    async (file) => {
      const wrap = (source: string) => (file.endsWith(".vue") ? vue(source) : source);
      const allowed = [
        'import { a } from "~/features/catalog/utils/links";',
        'import { b } from "~/features/auth";',
        'import { c } from "~/features/documents/editor";',
      ];
      for (const source of allowed) expect(await errorsOf({ file, source: wrap(source) }), source).toEqual([]);
      const refused = 'import { saveFile } from "~/features/certificates/utils/save-file";';
      expect((await errorsOf({ file, source: wrap(refused) })).join("\n")).toMatch(/^no-restricted-imports: .*app\/AGENTS\.md/s);
    },
  );

  it.each(["app/utils/x.ts", "app/layouts/x.vue"])("refuses a deep feature import in %s", async (file) => {
    const source = 'import { a } from "~/features/catalog/utils/links";';
    const errors = await errorsOf({ file, source: file.endsWith(".vue") ? vue(source) : source });
    expect(errors.join("\n")).toMatch(/^no-restricted-imports: .*app\/AGENTS\.md/s);
  });

  const PAGE_META = 'definePageMeta({ middleware: "signed-in" });';

  it.each(["app/features/auth/components/XPage.vue", "app/layouts/x.vue", "app/components/X.vue"])(
    "refuses definePageMeta in %s, where Nuxt ignores it",
    async (file) => {
      expect((await errorsOf({ file, source: vue(PAGE_META) })).join("\n")).toMatch(/^no-restricted-syntax: .*app\/pages\/.*app\/AGENTS\.md/s);
    },
  );

  it("allows definePageMeta in a route file", async () => {
    expect(await errorsOf({ file: route, source: page({ script: PAGE_META }) })).toEqual([]);
  });

  it.each(["app/pages/x.vue", "app/features/catalog/components/X.vue", "app/layouts/x.vue"])("keeps the code rules in %s", async (file) => {
    const cases = [
      { source: "export class A {}", says: "No classes" },
      { source: "function f(a: string, b: string) {\n  return a + b;\n}", says: "One input per function" },
      { source: 'import { a } from "../a";', says: "No ../ imports" },
    ];
    for (const { source, says } of cases) expect((await errorsOf({ file, source: vue(source) })).join("\n"), source).toContain(says);
  });
});

// server/AGENTS.md: a feature is reached through its index.ts (decision 0080).
describe("server feature doors as lint", { timeout: 60_000 }, () => {
  const refused = /^no-restricted-imports: .*only through #server\/features\/<name>.*server\/AGENTS\.md/s;
  const DEEP = 'import { a } from "#server/features/progress/progress.service";';

  it.each([
    "server/features/courses/x.service.ts",
    "server/orpc/x.ts",
    "server/http/x.ts",
    "server/middleware/x.ts",
    "server/orpc/router.ts",
    "server/auth/instance.ts",
    "server/routes/x.get.ts",
    "server/tasks/x.ts",
  ])("opens the door, and only the door, to %s", async (file) => {
    expect(await errorsOf({ file, source: 'import { a } from "#server/features/progress";' })).toEqual([]);
    expect((await errorsOf({ file, source: DEEP })).join("\n")).toMatch(refused);
    expect((await errorsOf({ file, source: 'export type { A } from "#server/features/progress/progress.types";' })).join("\n")).toMatch(refused);
    expect((await errorsOf({ file, source: 'import { a } from "../a";' })).join("\n")).toContain("No ../ imports");
  });

  it("opens a feature's own files to it", async () => {
    expect(await errorsOf({ file: "server/features/progress/x.service.ts", source: DEEP })).toEqual([]);
    // A name that only starts the same is another feature.
    expect((await errorsOf({ file: "server/features/courses/x.ts", source: 'import { a } from "#server/features/courses-x/a";' })).join("\n")).toMatch(refused);
  });

  it("opens procedures to the router alone, and the senders to the Worker's entry points alone", async () => {
    const procedures = 'import { a } from "#server/features/progress/progress.procedures";';
    const senders = 'import { a } from "#server/features/outbox/outbox.senders";';
    expect(await errorsOf({ file: "server/orpc/router.ts", source: procedures })).toEqual([]);
    expect((await errorsOf({ file: "server/orpc/router.ts", source: senders })).join("\n")).toMatch(refused);
    for (const file of ["server/auth/instance.ts", "server/routes/rpc/[...].ts", "server/routes/api/v1/courses/x.post.ts", "server/tasks/outbox/x.ts"]) {
      expect(await errorsOf({ file, source: senders }), file).toEqual([]);
      expect((await errorsOf({ file, source: procedures })).join("\n"), file).toMatch(refused);
    }
    expect((await errorsOf({ file: "server/orpc/outbox.ts", source: senders })).join("\n")).toMatch(refused);
  });

  it("leaves tests open", async () => {
    expect(await errorsOf({ file: "server/features/courses/tests/x.test.ts", source: DEEP })).toEqual([]);
  });

  it("keeps the code rules", async () => {
    for (const file of ["server/features/courses/x.service.ts", "server/orpc/router.ts", "server/tasks/x.ts"]) {
      expect((await errorsOf({ file, source: "export class A {}" })).join("\n")).toContain("No classes");
    }
  });
});
