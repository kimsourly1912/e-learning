// @vitest-environment happy-dom
import type { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { afterEach, describe, expect, it, vi } from "vitest";
import { editorBehaviour } from "../../../app/features/documents/editor/index.ts";
import { testEditor } from "./editor";

// The browser moves the cursor on a cursor key and ProseMirror reads the new place later: the editor asks for the scroll
// then, so the line is never left under the floating toolbar.

let editor: Editor;
afterEach(() => editor.destroy());

function open() {
  const line = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
  editor = testEditor({ content: { type: "doc", content: [line("one"), line("two")] }, extensions: editorBehaviour({ onProblems: vi.fn() }) });
}

/** ProseMirror reads a cursor the browser moved: does the editor ask for a scroll to it? */
function scrollsWhenCursorReadAt(pos: number) {
  const { transactions } = editor.state.applyTransaction(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, pos)));
  return transactions.some((tr) => tr.scrolledIntoView);
}

const key = (name: string) => editor.view.dom.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true }));

describe("after a cursor key", () => {
  it("scrolls when the new place arrives", () => {
    open();
    expect(scrollsWhenCursorReadAt(7)).toBe(false);
    key("ArrowDown");
    expect(scrollsWhenCursorReadAt(7)).toBe(true);
  });

  it("leaves a click's selection where it is", () => {
    open();
    key("ArrowDown");
    editor.view.dom.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    expect(scrollsWhenCursorReadAt(7)).toBe(false);
  });
});
