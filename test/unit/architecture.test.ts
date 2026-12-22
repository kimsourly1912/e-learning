import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Decision 0010: a feature's repository imports only its own schema file, server/db/schema/<feature>.ts.

const ROOT = resolve(import.meta.dirname, "../..");
const FEATURES_DIR = join(ROOT, "server/features");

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
