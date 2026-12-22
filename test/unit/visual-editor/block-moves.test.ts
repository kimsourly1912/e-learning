import { EditorState, NodeSelection, TextSelection } from "@tiptap/pm/state";
import { describe, expect, it } from "vitest";
import { documentSchema, moveBlock, topLevelBlockAt } from "../../../app/features/documents/editor/index.ts";

// Moving a block with the drag handle's menu or Alt+Shift+Up and Down (M17): the block swaps with its sibling, stays in
// its own parent, and the cursor goes with it.

const paragraph = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
const item = (text: string) => ({ type: "listItem", attrs: { checked: null }, content: [paragraph(text)] });

function stateOf(blocks: object[]) {
  return EditorState.create({ doc: documentSchema().nodeFromJSON({ type: "doc", content: blocks }) });
}

function texts(state: EditorState) {
  const found: string[] = [];
  state.doc.forEach((node) => found.push(node.textContent));
  return found;
}

interface BlockStartOptions {
  state: EditorState;
  index: number;
}

/** Where the n-th top-level block starts. */
function blockStart(options: BlockStartOptions) {
  const { state, index } = options;
  let pos = 0;
  for (let at = 0; at < index; at += 1) pos += state.doc.child(at).nodeSize;
  return pos;
}

describe("moving a block", () => {
  it("moves a top-level block up and down, and the cursor goes with it", () => {
    let state = stateOf([paragraph("one"), paragraph("two"), paragraph("three")]);
    // The cursor two letters into "two".
    state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, blockStart({ state, index: 1 }) + 3)));

    const up = state.tr;
    expect(moveBlock({ tr: up, pos: topLevelBlockAt({ selection: state.selection }), direction: "up" })).toBe(true);
    state = state.apply(up);
    expect(texts(state)).toEqual(["two", "one", "three"]);
    expect(state.selection.from).toBe(blockStart({ state, index: 0 }) + 3);

    const down = state.tr;
    expect(moveBlock({ tr: down, pos: topLevelBlockAt({ selection: state.selection }), direction: "down" })).toBe(true);
    state = state.apply(down);
    const again = state.tr;
    expect(moveBlock({ tr: again, pos: topLevelBlockAt({ selection: state.selection }), direction: "down" })).toBe(true);
    state = state.apply(again);
    expect(texts(state)).toEqual(["one", "three", "two"]);
    expect(state.doc.textBetween(state.selection.from, state.selection.from + 1)).toBe("o");
  });

  it("does nothing at the top or the bottom", () => {
    const state = stateOf([paragraph("one"), paragraph("two")]);
    const tr = state.tr;
    expect(moveBlock({ tr, pos: 0, direction: "up" })).toBe(false);
    expect(moveBlock({ tr, pos: blockStart({ state, index: 1 }), direction: "down" })).toBe(false);
    expect(tr.docChanged).toBe(false);
  });

  it("keeps a list item in its list: the last item doesn't move down out of it", () => {
    const state = stateOf([{ type: "bulletList", attrs: { tight: true }, content: [item("a"), item("b")] }, paragraph("after")]);
    const second = 1 + state.doc.child(0).child(0).nodeSize;
    const tr = state.tr;
    expect(moveBlock({ tr, pos: second, direction: "down" })).toBe(false);
    expect(moveBlock({ tr, pos: second, direction: "up" })).toBe(true);
    const moved = state.apply(tr);
    expect(moved.doc.child(0).textContent).toBe("ba");
    expect(moved.doc.child(1).textContent).toBe("after");
  });

  it("keeps a selected block selected", () => {
    let state = stateOf([paragraph("one"), { type: "horizontalRule" }]);
    const rule = blockStart({ state, index: 1 });
    state = state.apply(state.tr.setSelection(NodeSelection.create(state.doc, rule)));
    const tr = state.tr;
    expect(moveBlock({ tr, pos: topLevelBlockAt({ selection: state.selection }), direction: "up" })).toBe(true);
    state = state.apply(tr);
    expect(state.doc.child(0).type.name).toBe("horizontalRule");
    expect(state.selection).toBeInstanceOf(NodeSelection);
    expect(state.selection.from).toBe(0);
  });
});
