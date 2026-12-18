import { describe, expect, it } from "vitest";
import { DOCUMENT_SNIPPET_ITEMS } from "#shared/document-snippets";
import { checkMarkdown } from "#server/features/courses/markdown.rules";

const LESSON_ID = "0190a3b2-1c2d-7e3f-8a4b-5c6d7e8f9a0b";

describe("the author's Insert snippets", () => {
  it("offers the same eleven blocks as before the catalog (M15's menu)", () => {
    expect(DOCUMENT_SNIPPET_ITEMS.map((item) => item.id).sort()).toEqual(
      ["code-group", "collapsible", "diagram", "note", "prompt", "steps", "table", "tabs", "tip", "video", "warning"],
    );
  });

  for (const { id, snippet } of DOCUMENT_SNIPPET_ITEMS) {
    it(`"${id}" passes the allowlist and is stored as written`, async () => {
      const checked = await checkMarkdown({ markdown: snippet, lessonId: LESSON_ID });
      expect(checked.problems).toEqual([]);
      expect(checked.markdown).toBe(snippet);
    });
  }
});
