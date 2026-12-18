import { readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// The visual editor (TipTap, ProseMirror and the Markdown parser) loads only on the author's lesson page (M17): no
// learner page, layout, plugin or other feature may import it, or every page would carry it. Part B imports the editor
// door from the author lesson page with a lazy, client-only component.

const ROOT = resolve(import.meta.dirname, "../../..");
const HEAVY = [/^@tiptap\//, /^prosemirror-/, /features\/documents\/editor/, /^#shared\/documents\/markdown$/, /^comark$/];
const ALLOWED = [/^app\/features\/documents\/editor\//, /^app\/pages\/author\/courses\/\[id\]\/lessons\//];

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.(ts|vue)$/.test(entry.name) && !entry.parentPath.includes("/tests"))
    .map((entry) => relative(ROOT, join(entry.parentPath, entry.name)));
}

function heavyImports(source: string) {
  const pattern = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["']([^"']+)["']/g;
  return [...source.matchAll(pattern)].map((match) => match[1] ?? "").filter((specifier) => HEAVY.some((heavy) => heavy.test(specifier)));
}

describe("the visual editor loads only on the author lesson page", () => {
  it("no other app file imports TipTap, the parser or the editor", () => {
    const offenders = files(join(ROOT, "app"))
      .filter((file) => !ALLOWED.some((allowed) => allowed.test(file)))
      .flatMap((file) => heavyImports(readFileSync(join(ROOT, file), "utf8")).map((specifier) => `${file} -> ${specifier}`));
    expect(offenders).toEqual([]);
  });

  it("the check itself catches an import", () => {
    expect(heavyImports('import { openDocument } from "~/features/documents/editor";\nimport x from "@tiptap/core";')).toHaveLength(2);
  });
});
