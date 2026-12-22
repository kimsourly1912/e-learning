// @vitest-environment happy-dom
import type { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";
import { checkMarkdown } from "#server/features/courses/markdown.rules";
import { parseDocumentMarkdown } from "#shared/documents/markdown";
import { documentToMarkdown, openDocument, tiptapToComark } from "../../../app/features/documents/editor/index.ts";
import { testEditor } from "./editor";

// The table commands (M24, decision 0064). Each is run in a real editor, saved, and opened again: the Markdown must read
// back as the same Comark tree, and the server must store it unchanged.

const LESSON = "0190a3b2-1c2d-7e3f-8a4b-5c6d7e8f9a0b";
const PLAIN = "| A   | B   |\n| --- | --- |\n| 1   | 2   |\n| 3   | 4   |\n";
const ALIGNED = "| A   |  B  |   C |\n| :-- | :-: | --: |\n| 1   |  2  |   3 |\n";
const HEADER_ONLY = "| A   | B   |\n| --- | --- |\n";

let editor: Editor;
afterEach(() => editor.destroy());

/** Where the cell with this text starts. */
function cellAt(text: string) {
  let found = -1;
  editor.state.doc.descendants((node, pos) => {
    if (node.type.spec.tableRole?.toString().includes("cell") && node.textContent === text) found = pos;
  });
  if (found === -1) throw new Error(`No cell "${text}"`);
  return found;
}

/** Opens a lesson with the cursor in the cell `at`, or the cells from `at` to `to` selected. */
async function open(options: { markdown: string; at: string; to?: string }) {
  const { markdown, at, to = at } = options;
  const opened = await openDocument({ markdown });
  if (!opened.ok || opened.locked > 0) throw new Error("didn't open");
  editor = testEditor({ content: opened.content });
  if (to === at) editor.commands.setTextSelection(cellAt(at) + 2);
  else editor.commands.setCellSelection({ anchorCell: cellAt(at), headCell: cellAt(to) });
}

/** Saves, checks the round trip, and gives the table's rows as text ("" when there is no table left). */
async function saved() {
  const doc = editor.getJSON();
  const result = await documentToMarkdown({ doc });
  if (!result.ok) throw new Error(result.problems.join("; "));
  const { markdown } = result;
  const { nodes } = tiptapToComark({ doc });
  if (markdown !== "") expect(JSON.parse(JSON.stringify((await parseDocumentMarkdown(markdown)).nodes))).toEqual(JSON.parse(JSON.stringify(nodes)));
  const again = await openDocument({ markdown });
  expect(again).toMatchObject({ ok: true, locked: 0 });
  const checked = await checkMarkdown({ markdown, lessonId: LESSON });
  expect(checked.problems).toEqual([]);
  expect(checked.markdown).toBe(markdown);
  return markdown.split("\n").filter(Boolean).map((line) => line.replace(/ +/g, " ").replace(/-+/g, "-"));
}

describe("rows", () => {
  it("adds one above and below a body row", async () => {
    await open({ markdown: PLAIN, at: "3" });
    expect(editor.commands.addRowBefore()).toBe(true);
    expect(await saved()).toEqual(["| A | B |", "| - | - |", "| 1 | 2 |", "| | |", "| 3 | 4 |"]);
    expect(editor.commands.addRowAfter()).toBe(true);
    expect(await saved()).toEqual(["| A | B |", "| - | - |", "| 1 | 2 |", "| | |", "| 3 | 4 |", "| | |"]);
  });

  it("adds one under the header, never above it", async () => {
    await open({ markdown: PLAIN, at: "A" });
    expect(editor.can().addRowBefore()).toBe(false);
    expect(editor.commands.addRowBefore()).toBe(false);
    expect(await saved()).toEqual(["| A | B |", "| - | - |", "| 1 | 2 |", "| 3 | 4 |"]);
    expect(editor.commands.addRowAfter()).toBe(true);
    expect(await saved()).toEqual(["| A | B |", "| - | - |", "| | |", "| 1 | 2 |", "| 3 | 4 |"]);
  });

  it("gives a new row its columns' alignment, also from Tab in the last cell", async () => {
    await open({ markdown: ALIGNED, at: "3" });
    expect(editor.commands.addRowAfter()).toBe(true);
    expect((await saved()).slice(2)).toEqual(["| 1 | 2 | 3 |", "| | | |"]);
    editor.commands.setTextSelection(editor.state.doc.child(0).nodeSize - 4);
    editor.view.dom.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
    expect((await saved()).slice(2)).toEqual(["| 1 | 2 | 3 |", "| | | |", "| | | |"]);
  });

  it("deletes one, or every selected one", async () => {
    await open({ markdown: PLAIN, at: "1" });
    expect(editor.commands.deleteRow()).toBe(true);
    expect(await saved()).toEqual(["| A | B |", "| - | - |", "| 3 | 4 |"]);
  });

  it("refuses to delete the header, alone or with rows under it, and to turn it off", async () => {
    await open({ markdown: PLAIN, at: "A" });
    const before = editor.getJSON();
    expect(editor.can().deleteRow()).toBe(false);
    for (const name of ["deleteRow", "toggleHeaderRow", "toggleHeaderColumn", "toggleHeaderCell"] as const) expect(editor.commands[name](), name).toBe(false);
    editor.commands.setCellSelection({ anchorCell: cellAt("A"), headCell: cellAt("2") });
    expect(editor.commands.deleteRow()).toBe(false);
    expect(editor.getJSON()).toEqual(before);
  });

  it("deletes the table with its last body row", async () => {
    await open({ markdown: `Before\n\n${PLAIN}`, at: "1", to: "4" });
    expect(editor.commands.deleteRow()).toBe(true);
    expect(await saved()).toEqual(["Before"]);
  });
});

describe("columns", () => {
  it("adds one left and right", async () => {
    await open({ markdown: ALIGNED, at: "2" });
    expect(editor.commands.addColumnBefore()).toBe(true);
    expect(editor.commands.addColumnAfter()).toBe(true);
    expect(await saved()).toEqual(["| A | | B | | C |", "| :- | - | :-: | - | -: |", "| 1 | | 2 | | 3 |"]);
  });

  it("adds a header cell at the edge of a table that is only a header", async () => {
    await open({ markdown: HEADER_ONLY, at: "B" });
    expect(editor.commands.addColumnAfter()).toBe(true);
    expect(await saved()).toEqual(["| A | B | |", "| - | - | - |"]);
  });

  it("deletes one", async () => {
    await open({ markdown: ALIGNED, at: "B" });
    expect(editor.commands.deleteColumn()).toBe(true);
    expect(await saved()).toEqual(["| A | C |", "| :- | -: |", "| 1 | 3 |"]);
  });

  it("deletes the table with its last column", async () => {
    await open({ markdown: `${PLAIN}\nAfter\n`, at: "1", to: "2" });
    expect(editor.commands.deleteColumn()).toBe(true);
    expect(await saved()).toEqual(["After"]);
  });
});

describe("alignment", () => {
  it.each([["left", ":-"], ["center", ":-:"], ["right", "-:"], [null, "-"]] as const)("sets %s on every cell of the column", async (align, mark) => {
    // From a column that is aligned another way, so "none" has something to take off.
    await open({ markdown: ALIGNED, at: align === "center" ? "3" : "2" });
    expect(editor.commands.setColumnAlign(align)).toBe(true);
    expect((await saved())[1]).toBe(align === "center" ? "| :- | :-: | :-: |" : `| :- | ${mark} | -: |`);
    const { nodes } = tiptapToComark({ doc: editor.getJSON() });
    const styles = [...JSON.stringify(nodes).matchAll(/text-align:\w+/g)].map(([style]) => style);
    if (align) expect(styles.filter((style) => style === `text-align:${align}`).length).toBeGreaterThanOrEqual(2);
    else expect(styles).toHaveLength(4);
  });

  it("covers every selected column", async () => {
    await open({ markdown: PLAIN, at: "1", to: "2" });
    expect(editor.commands.setColumnAlign("right")).toBe(true);
    expect((await saved())[1]).toBe("| -: | -: |");
  });
});

describe("the table", () => {
  it("is deleted whole, also as the only block and inside a note", async () => {
    await open({ markdown: PLAIN, at: "A" });
    expect(editor.commands.deleteTable()).toBe(true);
    expect(await saved()).toEqual([]);
    editor.destroy();
    await open({ markdown: `::note\n${PLAIN}::\n`, at: "1" });
    expect(editor.commands.deleteTable()).toBe(true);
    expect(await saved()).toEqual(["::note", "::"]);
  });

  it("commands do nothing outside a table, and asking whether one can run changes nothing", async () => {
    await open({ markdown: `Text\n\n${PLAIN}`, at: "1" });
    const before = editor.getJSON();
    const can = editor.can();
    expect([can.addRowBefore(), can.addRowAfter(), can.addColumnBefore(), can.addColumnAfter(), can.deleteRow(), can.deleteColumn(), can.setColumnAlign("left"), can.deleteTable()]).toEqual(Array(8).fill(true));
    expect(editor.getJSON()).toEqual(before);
    editor.commands.setTextSelection(1);
    for (const name of ["addRowBefore", "addRowAfter", "addColumnBefore", "addColumnAfter", "deleteRow", "deleteColumn", "deleteTable"] as const) expect(editor.commands[name](), name).toBe(false);
    expect(editor.commands.setColumnAlign("left")).toBe(false);
    expect(editor.getJSON()).toEqual(before);
  });
});

describe("paste", () => {
  it("gives pasted cells their column's alignment, so the table still saves", async () => {
    await open({ markdown: ALIGNED, at: "1" });
    // Two cells copied from a table aligned the other way.
    editor.view.pasteHTML('<table><tbody><tr><td data-align="right">x</td><td data-align="left">y</td></tr></tbody></table>');
    expect((await saved()).slice(2)).toEqual(["| x | y | 3 |"]);
  });

  it("does the same when the paste adds a column", async () => {
    await open({ markdown: ALIGNED, at: "3" });
    editor.view.pasteHTML('<table><tbody><tr><td data-align="left">x</td><td data-align="center">y</td></tr></tbody></table>');
    expect((await saved()).slice(2)).toEqual(["| 1 | 2 | x | y |"]);
  });
});
