// @vitest-environment happy-dom
import type { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";
import { SLASH_ITEMS, selectInserted, slashItemContent } from "../../../app/features/documents/editor/slash-items.ts";
import { testEditor } from "./editor";

// Where the cursor is after a block goes in. A starter diagram has words of its own: the cursor goes after it, so the
// editor draws it as the learner will see it (M24), not with its text open.

let editor: Editor;
afterEach(() => editor.destroy());

async function insert(id: string) {
  editor = testEditor({ content: { type: "doc", content: [{ type: "paragraph" }] } });
  const { content } = await slashItemContent(SLASH_ITEMS.find((item) => item.id === id)!);
  editor
    .chain()
    .insertContent(content)
    .command(({ tr }) => {
      selectInserted(tr);
      return true;
    })
    .run();
  return editor.state.selection.$from.parent;
}

describe("the cursor after an insert", () => {
  it("is in a blank block, to type in", async () => {
    expect((await insert("code-block")).type.name).toBe("codeBlock");
  });

  it("is after a starter, on a line of its own", async () => {
    const at = await insert("flowchart");
    expect(at.type.name).toBe("paragraph");
    expect(at.textContent).toBe("");
    expect(editor.state.doc.firstChild!.type.name).toBe("codeBlock");
  });
});
