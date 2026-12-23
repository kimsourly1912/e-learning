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

describe("keys", () => {
  const press = (init: KeyboardEventInit) => editor.view.dom.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init }));

  it("Enter starts a new line in the cell, as Shift+Enter does, and Tab goes to the next cell", async () => {
    await open({ markdown: PLAIN, at: "1" });
    editor.commands.setTextSelection(cellAt("1") + 3);
    press({ key: "Enter" });
    editor.commands.insertContent("two");
    press({ key: "Enter", shiftKey: true });
    editor.commands.insertContent("three");
    press({ key: "Tab" });
    editor.commands.insertContent("next");
    expect((await saved())[2]).toBe("| 1<br>two<br>three | next |");
    press({ key: "Tab", shiftKey: true });
    editor.commands.insertContent("back");
    expect((await saved())[2]).toBe("| back | next |");
  });

  it("Enter does the same in a table inside a list, and leaves several selected cells alone", async () => {
    await open({ markdown: "- item\n\n  | A   |\n  | --- |\n  | 1   |\n", at: "1" });
    press({ key: "Enter" });
    expect((await saved()).at(-1)).toBe(" | <br>1 |");
    editor.destroy();
    await open({ markdown: PLAIN, at: "1", to: "4" });
    const before = editor.getJSON();
    press({ key: "Enter" });
    expect(editor.getJSON()).toEqual(before);
  });

  it("Enter leaves a selected picture in a cell alone", async () => {
    await open({ markdown: `| A   |\n| --- |\n| ![A cat](/files/lesson-images/${LESSON}/${LESSON}.webp) |\n`, at: "A" });
    let picture = -1;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === "image") picture = pos;
    });
    editor.commands.setNodeSelection(picture);
    const before = editor.getJSON();
    press({ key: "Enter" });
    expect(editor.getJSON()).toEqual(before);
  });

  it.each(["Backspace", "Delete"])("%s deletes a table whose cells are all selected, and only empties some of them", async (key) => {
    for (const [markdown, last] of [[PLAIN, "4"], [LOOK, "Doing"]] as const) {
      await open({ markdown: `Before.\n\n${markdown}`, at: "A", to: last });
      press({ key });
      expect(await saved()).toEqual(["Before."]);
      editor.destroy();
    }
    await open({ markdown: PLAIN, at: "1", to: "2" });
    press({ key });
    expect(await saved()).toEqual(["| A | B |", "| - | - |", "| | |", "| 3 | 4 |"]);
  });

  it.each(["Backspace", "Delete"])("%s takes out a dropdown's whole value", async (key) => {
    await open({ markdown: LOOK, at: "Done" });
    press({ key });
    expect((await saved())[3]).toBe("| 1 | b | |");
  });
});

const LOOK = '::table{widths="100,200,300" fills="2.1:blue" dropdowns="3:To do=gray,Doing=blue,Done=green"}\n| A   | B   | State |\n| :-- | --- | ----- |\n| 1   | b   | Done  |\n| 2   | a   | To do |\n| 3   |     | Doing |\n::\n';

describe("moving", () => {
  it("moves a row under the header, with its colour, and says when it can't", async () => {
    await open({ markdown: LOOK, at: "1" });
    expect(editor.can().moveTableRow("back")).toBe(false);
    expect(editor.commands.moveTableRow("forward")).toBe(true);
    expect(await saved()).toEqual(['::table{widths="100,200,300" fills="3.1:blue" dropdowns="3:To do=gray,Doing=blue,Done=green"}', "| A | B | State |", "| :- | - | - |", "| 2 | a | To do |", "| 1 | b | Done |", "| 3 | | Doing |", "::"]);
    // The cursor went along.
    expect(editor.state.selection.$from.parent.textContent).toBe("1");
    editor.commands.undo?.();
    editor.commands.setTextSelection(cellAt("A") + 2);
    for (const step of ["back", "forward"] as const) expect(editor.commands.moveTableRow(step)).toBe(false);
  });

  it("moves a column with its width, alignment and dropdown", async () => {
    await open({ markdown: LOOK, at: "State" });
    expect(editor.can().moveTableColumn("forward")).toBe(false);
    expect(editor.commands.moveTableColumn("back")).toBe(true);
    expect((await saved()).slice(0, 4)).toEqual(['::table{widths="100,300,200" fills="2.1:blue" dropdowns="2:To do=gray,Doing=blue,Done=green"}', "| A | State | B |", "| :- | - | - |", "| 1 | Done | b |"]);
  });

  it("moves every selected row, which stay selected", async () => {
    await open({ markdown: LOOK, at: "2", to: "Doing" });
    expect(editor.commands.moveTableRow("back")).toBe(true);
    expect((await saved()).slice(3, 6).map((row) => row.slice(0, 5))).toEqual(["| 2 |", "| 3 |", "| 1 |"]);
    expect(editor.commands.moveTableRow("forward")).toBe(true);
    expect((await saved()).slice(3, 6).map((row) => row.slice(0, 5))).toEqual(["| 1 |", "| 2 |", "| 3 |"]);
  });
});

describe("sorting", () => {
  it("moves whole rows under a header that stays, and keeps their colours", async () => {
    await open({ markdown: LOOK, at: "b" });
    expect(editor.commands.sortTable("ascending")).toBe(true);
    const lines = await saved();
    expect(lines[0]).toContain('fills="3.1:blue"');
    expect(lines.slice(1, 6)).toEqual(["| A | B | State |", "| :- | - | - |", "| 2 | a | To do |", "| 1 | b | Done |", "| 3 | | Doing |"]);
    expect(editor.commands.sortTable("descending")).toBe(true);
    expect((await saved()).slice(3, 6)).toEqual(["| 1 | b | Done |", "| 2 | a | To do |", "| 3 | | Doing |"]);
  });

  it("sorts a dropdown in the order of its options, from a whole selected column", async () => {
    await open({ markdown: LOOK, at: "State", to: "Doing" });
    expect(editor.commands.sortTable("ascending")).toBe(true);
    expect((await saved()).slice(3, 6)).toEqual(["| 2 | a | To do |", "| 3 | | Doing |", "| 1 | b | Done |"]);
  });

  it("has nothing to do with one row", async () => {
    await open({ markdown: ALIGNED, at: "1" });
    expect(editor.can().sortTable("ascending")).toBe(false);
  });
});

describe("the look", () => {
  it("colours the selected cells and takes the colour off", async () => {
    await open({ markdown: PLAIN, at: "1", to: "4" });
    expect(editor.commands.setCellFill("yellow")).toBe(true);
    expect((await saved())[0]).toBe('::table{fills="2.1:yellow,2.2:yellow,3.1:yellow,3.2:yellow"}');
    expect(editor.commands.setCellFill(null)).toBe(true);
    // Back to plain Markdown: a table without a look has no wrapper.
    expect(await saved()).toEqual(["| A | B |", "| - | - |", "| 1 | 2 |", "| 3 | 4 |"]);
  });

  it("keeps the widths, layout and borders, and gives a new column a width", async () => {
    await open({ markdown: PLAIN, at: "2" });
    expect(editor.commands.setTableLook({ pos: 0, widths: [10, 200.4], layout: "full", borders: "rows" })).toBe(true);
    expect((await saved())[0]).toBe('::table{widths="48,200" layout="full" borders="rows"}');
    expect(editor.commands.addColumnAfter()).toBe(true);
    expect((await saved())[0]).toContain('widths="48,200,160"');
    expect(editor.commands.deleteColumn()).toBe(true);
    expect((await saved())[0]).toContain('widths="48,160"');
    expect(editor.commands.setTableLook({ pos: 0, widths: null, layout: "fit" })).toBe(true);
    expect((await saved())[0]).toBe('::table{layout="fit" borders="rows"}');
  });

  it("saves in a list too, and says why it can't in a task", async () => {
    await open({ markdown: "- item\n  - deep\n    | A   |\n    | --- |\n    | 1   |\n- next\n", at: "1" });
    editor.commands.setCellFill("red");
    // The list gets space between its items, as Markdown writes one that holds a ::block.
    const result = await documentToMarkdown({ doc: editor.getJSON() });
    expect(result).toMatchObject({ ok: true, markdown: expect.stringContaining('::table{fills="2.1:red"}') });
    if (result.ok) expect(await openDocument({ markdown: result.markdown })).toMatchObject({ ok: true, locked: 0 });
    editor.destroy();
    await open({ markdown: "- [ ] item\n  | A   |\n  | --- |\n  | 1   |\n", at: "1" });
    editor.commands.setCellFill("red");
    expect(await documentToMarkdown({ doc: editor.getJSON() })).toEqual({ ok: false, problems: ["a table in a task item can't have widths, colors, borders or dropdowns"] });
  });

  it("refuses a place that has no table", async () => {
    await open({ markdown: `Text\n\n${PLAIN}`, at: "1" });
    expect(editor.commands.setTableLook({ pos: 0, borders: "none" })).toBe(false);
  });
});

describe("dropdowns", () => {
  it("makes a column a dropdown, chooses, renames and clears", async () => {
    await open({ markdown: PLAIN, at: "2" });
    const options = [{ label: "2", color: "gray" as const }, { label: "Done", color: "green" as const }];
    expect(editor.commands.chooseOption("Done")).toBe(false);
    expect(editor.commands.setColumnOptions({ options })).toBe(true);
    expect(editor.commands.chooseOption("Nope")).toBe(false);
    expect(editor.commands.setColumnOptions({ options: [{ label: "Two", color: "red" }, options[1]!], renamed: new Map([["2", "Two"]]) })).toBe(true);
    expect(await saved()).toEqual(['::table{dropdowns="2:Two=red,Done=green"}', "| A | B |", "| - | - |", "| 1 | Two |", "| 3 | 4 |", "::"]);
    expect(editor.commands.chooseOption("Done")).toBe(true);
    expect((await saved())[3]).toBe("| 1 | Done |");
    expect(editor.view.dom.querySelector("[data-option=green]")?.textContent).toBe("Done");
    editor.view.dom.dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", bubbles: true, cancelable: true }));
    expect((await saved())[3]).toBe("| 1 | |");
    expect(editor.commands.setColumnOptions({ options: null })).toBe(true);
    expect((await saved())[0]).toBe("| A | B |");
  });

  it("opens the list in place of typing or a new line", async () => {
    await open({ markdown: LOOK, at: "Done" });
    let opened = 0;
    editor.view.dom.addEventListener("table-options", () => (opened += 1));
    editor.view.dom.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    const { from, to } = editor.state.selection;
    expect(editor.view.someProp("handleTextInput", (handle) => handle(editor.view, from, to, "x", () => editor.state.tr))).toBe(true);
    expect(opened).toBe(2);
    expect((await saved())[3]).toBe("| 1 | b | Done |");
  });
});

describe("opening", () => {
  it("opens a look with its props in another order, and locks one that doesn't match the table", async () => {
    const table = "| A   | B   |\n| --- | --- |\n| 1   | 2   |\n::\n";
    expect(await openDocument({ markdown: `::table{fills="2.2:red, 1.1:blue" borders="rows" widths="100,100"}\n${table}` })).toMatchObject({ ok: true, locked: 0 });
    for (const wrong of ['widths="100"', 'layout="fit" widths="100,100"', 'fills="9.1:red"', 'dropdowns="3:a=red"']) {
      expect(await openDocument({ markdown: `::table{${wrong}}\n${table}` }), wrong).toMatchObject({ ok: true, locked: 1 });
    }
    await open({ markdown: PLAIN, at: "1" });
  });

  it("copies and pastes a table with its look, but no value a save would refuse", async () => {
    await open({ markdown: LOOK, at: "1" });
    const html = editor.view.serializeForClipboard(editor.state.doc.slice(0, editor.state.doc.content.size)).dom.innerHTML;
    editor.commands.setContent("<p></p>");
    editor.view.pasteHTML(html);
    expect((await saved())[0]).toBe('::table{widths="100,200,300" fills="2.1:blue" dropdowns="3:To do=gray,Doing=blue,Done=green"}');
    editor.commands.setContent("<p></p>");
    editor.view.pasteHTML('<table data-borders="x"><tbody><tr><th data-fill="url(x)" data-width="9" colwidth="90">a</th></tr></tbody></table>');
    expect(await saved()).toEqual(["| a |", "| - |"]);
  });
});
