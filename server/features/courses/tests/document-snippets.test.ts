import { describe, expect, it } from "vitest";
import { DOCUMENT_SNIPPETS, DOCUMENT_SNIPPET_IDS } from "#shared/document-snippets";
import { checkMarkdown } from "#server/features/courses/markdown.rules";

const LESSON_ID = "0190a3b2-1c2d-7e3f-8a4b-5c6d7e8f9a0b";

describe("the author's Insert snippets", () => {
  for (const id of DOCUMENT_SNIPPET_IDS) {
    it(`"${id}" passes the allowlist and is stored as written`, async () => {
      const snippet = DOCUMENT_SNIPPETS[id];
      const checked = await checkMarkdown({ markdown: snippet, lessonId: LESSON_ID });
      expect(checked.problems).toEqual([]);
      expect(checked.markdown).toBe(snippet);
    });
  }
});
