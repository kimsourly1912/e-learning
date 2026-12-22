import { describe, expect, it } from "vitest";
import { checkClientChunks } from "../../scripts/client-chunks.ts";
import type { ClientManifest } from "../../scripts/client-chunks.ts";

// The check CI runs on the real build (scripts/check-client-chunks.ts), on small made-up builds.

const scripts = new Map([
  ["entry.js", "app"], ["shared.js", "vue"], ["learn.js", "player"], ["lesson.js", "author page"],
  ["editor.js", "ProseMirror"], ["shiki.js", "ShikiError"], ["mermaid.js", "UnknownDiagramError"],
]);

function build(imports: Record<string, string[]> = {}): ClientManifest {
  const chunk = (name: string, file: string, isEntry?: boolean) => ({ [name]: { file, isEntry, imports: imports[name] ?? [] } });
  return {
    ...chunk("entry", "entry.js", true),
    ...chunk("_shared.js", "shared.js"),
    ...chunk("pages/learn/[courseId]/[lessonId].vue", "learn.js"),
    ...chunk("pages/author/lesson.vue", "lesson.js"),
    ...chunk("editor", "editor.js"),
    ...chunk("shiki", "shiki.js"),
    ...chunk("mermaid", "mermaid.js"),
  };
}

describe("checkClientChunks", () => {
  it("passes a build that loads the heavy libraries on demand, or from an author page", () => {
    expect(checkClientChunks({ manifest: build({ "entry": ["_shared.js"], "pages/author/lesson.vue": ["editor"] }), scripts })).toEqual([]);
  });

  it("finds one in the entry or a learner page, also through a shared chunk", () => {
    expect(checkClientChunks({ manifest: build({ entry: ["_shared.js"], "_shared.js": ["shiki", "entry"] }), scripts })).toEqual(["entry loads Shiki (shiki.js)"]);
    expect(checkClientChunks({ manifest: build({ "pages/learn/[courseId]/[lessonId].vue": ["mermaid"] }), scripts })).toEqual(["pages/learn/[courseId]/[lessonId].vue loads Mermaid (mermaid.js)"]);
  });

  it("fails when it has nothing to look at", () => {
    expect(checkClientChunks({ manifest: {}, scripts: new Map() })).toHaveLength(5);
  });
});
