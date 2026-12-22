import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { checkFormatMarkdown } from "#server/features/courses/markdown.rules";
import { checkLessonFile } from "#server/features/lesson-format";
import { DOCUMENT_BLOCKS, DOCUMENT_ELEMENTS } from "#shared/documents/blocks";
import { parseLessonFile } from "#shared/documents/lesson-file";
import { parseDocumentMarkdown } from "#shared/documents/markdown";

// The published example lesson (public/lesson-format/example.md, made by `pnpm format:build`) is what agents copy:
// it must pass the check and show every element of the catalog.

const EXAMPLE = readFileSync(resolve(import.meta.dirname, "../../../../public/lesson-format/example.md"), "utf8");

interface TagsOptions {
  nodes: unknown[];
  out?: Set<string>;
}

function tags(options: TagsOptions) {
  const { nodes, out = new Set<string>() } = options;
  for (const node of nodes) {
    if (!Array.isArray(node)) continue;
    const [tag, , ...children] = node as [string, unknown, ...unknown[]];
    out.add(tag);
    tags({ nodes: children, out });
  }
  return out;
}

describe("the example lesson file", () => {
  it("passes the public check with no problems", async () => {
    expect(await checkLessonFile({ text: EXAMPLE })).toMatchObject({ ok: true, problems: [] });
  });

  it("uses every element of the catalog (# is written as ##, so h1 is the one left out)", async () => {
    const { body } = await parseLessonFile({ text: EXAMPLE });
    const used = tags({ nodes: (await parseDocumentMarkdown(body)).nodes });
    const missing = [...DOCUMENT_ELEMENTS.keys()].filter((tag) => tag !== "h1" && !used.has(tag));
    expect(missing).toEqual([]);
  });

  it.each(DOCUMENT_BLOCKS.filter((block) => block.insert?.snippet).map((block) => [block.id, block.insert!.snippet!] as const))(
    "the %s snippet passes the check alone",
    async (_id, snippet) => {
      expect((await checkFormatMarkdown({ markdown: snippet })).problems).toEqual([]);
    },
  );
});
