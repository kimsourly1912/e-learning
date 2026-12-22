import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Decision 0010: a feature's repository imports only its own schema file, server/db/schema/<feature>.ts.
// Decision 0071: in app/features/<name>/ the kind of file picks the folder.

const ROOT = resolve(import.meta.dirname, "../..");
const FEATURES_DIR = join(ROOT, "server/features");
const APP_FEATURES_DIR = join(ROOT, "app/features");
/** The files a feature's root may hold. */
const ROOT_FILES = new Set(["index.ts", "AGENTS.md", "CLAUDE.md"]);

function listRepositoryFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".repository.ts"))
    .map((entry) => join(entry.parentPath, entry.name));
}

/** Every module specifier in import/export ... from "x", import("x") and bare import "x". */
function importSpecifiers(source: string) {
  const pattern = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/g;
  return [...source.matchAll(pattern)].map((match) => match[1] ?? "");
}

/** Returns the schema file name a specifier points at ("index" for the folder), or undefined if it isn't one. */
function schemaTarget(specifier: string) {
  const match = /(?:^|\/)db\/schema(?:\/([^/]+?))?(?:\.ts)?$/.exec(specifier);
  if (!match) return undefined;
  return match[1] ?? "index";
}

interface FindSchemaViolationsOptions {
  file: string;
  source: string;
}

export function findSchemaViolations(options: FindSchemaViolationsOptions) {
  const { file, source } = options;
  const feature = relative(FEATURES_DIR, file).split(/[\\/]/)[0];
  return importSpecifiers(source).filter((specifier) => {
    const target = schemaTarget(specifier);
    return target !== undefined && target !== feature;
  });
}

describe("repository schema imports", () => {
  const files = listRepositoryFiles(FEATURES_DIR);

  it.each(files.map((file) => [relative(ROOT, file), file] as const))(
    "%s imports only its own feature's schema",
    (_name, file) => {
      expect(findSchemaViolations({ file, source: readFileSync(file, "utf8") })).toEqual([]);
    },
  );

  it("the check itself catches violations", () => {
    const file = join(FEATURES_DIR, "certificates/certificates.repository.ts");
    const source = [
      'import { certificates } from "#server/db/schema/certificates";',
      'import { courses } from "#server/db/schema/courses";',
      'import * as schema from "#server/db/schema";',
      'import { lessons } from "../../db/schema/lessons";',
      'import type { Db } from "#server/utils/db";',
    ].join("\n");
    expect(findSchemaViolations({ file, source })).toEqual([
      "#server/db/schema/courses",
      "#server/db/schema",
      "../../db/schema/lessons",
    ]);
  });
});

/** `path` is relative to app/features, with `/`. Returns what is wrong with where the file is, or undefined. */
export function misplaced(path: string) {
  // documents/editor is a second door with its own shape.
  if (path.startsWith("documents/editor/")) return undefined;
  const [, ...inside] = path.split("/");
  const name = inside.at(-1) ?? "";
  const folder = inside.length > 1 ? inside[0] : undefined;
  if (folder === undefined) return ROOT_FILES.has(name) ? undefined : "the root holds only index.ts, AGENTS.md and CLAUDE.md";
  const isVue = name.endsWith(".vue");
  if (isVue !== (folder === "components")) return "components/ holds the .vue files, and only them";
  const isComposable = /^use.*\.ts$/.test(name);
  if (isComposable !== (folder === "composables") && folder !== "tests") return "composables/ holds the use*.ts files, and only them";
  return undefined;
}

describe("app feature folders", () => {
  const paths = readdirSync(APP_FEATURES_DIR, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(APP_FEATURES_DIR, join(entry.parentPath, entry.name)).replaceAll("\\", "/"));

  it("every file is in the folder its kind picks", () => {
    expect(paths.length).toBeGreaterThan(100);
    const problems = paths.flatMap((path) => {
      const problem = misplaced(path);
      return problem ? [`${path}: ${problem}`] : [];
    });
    expect(problems).toEqual([]);
  });

  it("the check itself catches violations", () => {
    const wrong = [
      "catalog/CourseCard.vue",
      "catalog/links.ts",
      "catalog/useLinks.ts",
      "catalog/utils/Card.vue",
      "catalog/components/links.ts",
      "catalog/utils/useLinks.ts",
      "catalog/composables/links.ts",
      "documents/tree.ts",
    ];
    expect(wrong.filter((path) => misplaced(path))).toEqual(wrong);
    const right = [
      "catalog/index.ts",
      "catalog/AGENTS.md",
      "catalog/CLAUDE.md",
      "catalog/components/CourseCard.vue",
      "catalog/composables/useLinks.ts",
      "catalog/schemas/form.ts",
      "catalog/utils/links.ts",
      "catalog/tests/links.test.ts",
      "documents/editor/index.ts",
      "documents/editor/views/use-cursor-inside.ts",
    ];
    expect(right.filter((path) => misplaced(path))).toEqual([]);
  });
});
