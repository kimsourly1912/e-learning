import { readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// The visual editor (TipTap, ProseMirror and the Markdown parser) loads only on the author's lesson page (M17): no
// learner page, layout, plugin or other feature may import it, or every page would carry it. The author lesson page
// reaches it through LessonBodyEditor, which loads the editor with `import()` only when a document lesson opens, so
// the page's own chunk stays small and the editor is a chunk of its own. The built chunks are checked by the
// "learner pages load no editor" e2e test (test/e2e/visual-editor.spec.ts).

const ROOT = resolve(import.meta.dirname, "../../..");
const HEAVY = [/^@tiptap\//, /^prosemirror-/, /features\/documents\/editor/, /^#shared\/documents\/markdown$/, /^comark$/];
const EDITOR_FOLDER = /^app\/features\/documents\/editor\//;
/** The two files that may name the editor: the author lesson page and the component that loads it. */
const ALLOWED = [EDITOR_FOLDER, /^app\/pages\/author\/courses\/\[id\]\/lessons\//, /^app\/features\/authoring\/components\/LessonBodyEditor\.vue$/];

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && /\.(ts|vue)$/.test(entry.name) && !entry.parentPath.includes("/tests"))
    .map((entry) => relative(ROOT, join(entry.parentPath, entry.name)));
}

/** Every import, with whether it is a dynamic `import()` (loaded on demand) or a static one. */
function importsOf(source: string) {
  // `import type` is erased by the build, so it carries nothing to the browser.
  // So is `typeof import("...")` in a type position.
  const code = source.replace(/\bimport\s+type\s[^;]*?\sfrom\s*["'][^"']+["'];?/gs, "").replace(/typeof\s+import\s*\([^)]*\)/g, "");
  const pattern = /(?:\bfrom\s*|(\bimport\s*\(\s*)|\bimport\s+)["']([^"']+)["']/g;
  return [...code.matchAll(pattern)]
    .map((match) => ({ specifier: match[2] ?? "", dynamic: match[1] !== undefined }));
}

function heavyImportsOf(source: string) {
  return importsOf(source).filter(({ specifier }) => HEAVY.some((heavy) => heavy.test(specifier)));
}

function heavyImports(source: string) {
  return heavyImportsOf(source).map(({ specifier }) => specifier);
}

describe("the visual editor loads only on the author lesson page", () => {
  it("no other app file imports TipTap, the parser or the editor", () => {
    const offenders = files(join(ROOT, "app"))
      .filter((file) => !ALLOWED.some((allowed) => allowed.test(file)))
      .flatMap((file) => heavyImports(readFileSync(join(ROOT, file), "utf8")).map((specifier) => `${file} -> ${specifier}`));
    expect(offenders).toEqual([]);
  });

  it("the author lesson page and its editor component load the editor on demand, never with a static import", () => {
    const loaders = files(join(ROOT, "app")).filter((file) => ALLOWED.slice(1).some((allowed) => allowed.test(file)));
    expect(loaders).toContain("app/features/authoring/components/LessonBodyEditor.vue");
    expect(loaders.some((file) => file.includes("[lessonId].vue"))).toBe(true);
    const statics = loaders.flatMap((file) =>
      heavyImportsOf(readFileSync(join(ROOT, file), "utf8"))
        .filter(({ dynamic }) => !dynamic)
        .map(({ specifier }) => `${file} -> ${specifier}`),
    );
    expect(statics).toEqual([]);
    // ...and it does load the editor (the visual editor, and the converters for opening a lesson).
    const body = heavyImportsOf(readFileSync(join(ROOT, "app/features/authoring/components/LessonBodyEditor.vue"), "utf8"));
    expect(body.filter(({ dynamic }) => dynamic).map(({ specifier }) => specifier).sort()).toEqual([
      "~/features/documents/editor",
      "~/features/documents/editor/VisualEditor.vue",
    ]);
  });

  it("no learner page, layout or plugin names the editor even indirectly through the authoring door", () => {
    // The authoring door (features/authoring/index.ts) exports LessonBodyEditor, so what it imports must stay light.
    const door = readFileSync(join(ROOT, "app/features/authoring/index.ts"), "utf8");
    expect(heavyImports(door)).toEqual([]);
  });

  it("Shiki and Mermaid load only on demand: no app file names them outside an import(), but the chunk Shiki is in", () => {
    const heavy = /^(?:shiki|mermaid|@shikijs|d3-transition)(?:\/|$)|code-highlighter$/;
    const found = files(join(ROOT, "app")).flatMap((file) => importsOf(readFileSync(join(ROOT, file), "utf8")).filter(({ specifier }) => heavy.test(specifier)).map((each) => ({ file, ...each })));
    const highlighter = "app/features/documents/editor/code-highlighter.ts";
    expect(found.filter(({ file, dynamic }) => !dynamic && file !== highlighter)).toEqual([]);
    expect([...new Set(found.filter(({ dynamic }) => dynamic).map(({ file }) => file))].sort()).toEqual([
      "app/features/documents/editor/code-colors.ts",
      highlighter,
      "app/features/documents/utils/load-mermaid.ts",
    ]);
  });

  it("the check itself catches an import, and tells a dynamic one from a static one", () => {
    expect(heavyImports('import { openDocument } from "~/features/documents/editor";\nimport x from "@tiptap/core";')).toHaveLength(2);
    expect(heavyImports('import type { JSONContent } from "@tiptap/core";')).toEqual([]);
    expect(heavyImportsOf('const a = () => import("~/features/documents/editor/VisualEditor.vue");\nimport z from "@tiptap/core";')).toEqual([
      { specifier: "~/features/documents/editor/VisualEditor.vue", dynamic: true },
      { specifier: "@tiptap/core", dynamic: false },
    ]);
  });
});
