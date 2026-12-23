import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { checkFormatMarkdown, checkMarkdown } from "#server/features/courses/markdown.rules";
import { readTableDropdowns, readTableFills, readTableWidths, writeTableDropdowns } from "#shared/documents/table-look";
import { sortedRows } from "../../app/features/documents/editor/table-sort.ts";
import { evenWidths, resizeColumn, widthsWithin } from "../../app/features/documents/editor/table-widths.ts";

// A table's look (decision 0082): how it is stored, what the server refuses, and the sums behind sorting and resizing.

const LESSON = "0190a3b2-1c2d-7e3f-8a4b-5c6d7e8f9a0b";
const table = (props: string) => `::table{${props}}\n| A | B |\n| - | - |\n| 1 | 2 |\n::\n`;
const check = (props: string) => checkMarkdown({ markdown: table(props), lessonId: LESSON });

describe("the classes", () => {
  // Without it a class that only this file uses is never made, and nothing says so: a chip just has the wrong border.
  it("are where Tailwind looks for them", () => {
    const source = /@source "(.+table-classes\.ts)";/.exec(readFileSync("app/assets/css/main.css", "utf8"))?.[1];
    expect(source).toBeDefined();
    expect(existsSync(resolve("app/assets/css", source!))).toBe(true);
  });
});

describe("the stored values", () => {
  it("reads widths, and refuses what isn't a list of them", () => {
    expect(readTableWidths("48,1600")).toEqual([48, 1600]);
    for (const wrong of ["", "47", "1601", "100,", "100px", "1e2", "100, 100", 100, null]) expect(readTableWidths(wrong), String(wrong)).toBeNull();
  });

  it("reads fills, and refuses an unknown colour, a bad place and a cell named twice", () => {
    expect(readTableFills("2.1:blue, 1.2:red")).toEqual([{ row: 2, column: 1, color: "blue" }, { row: 1, column: 2, color: "red" }]);
    for (const wrong of ["", "2.1:pink", "0.1:red", "2.1", "2.1:red,2.1:blue", "2.1:constructor"]) expect(readTableFills(wrong), wrong).toBeNull();
  });

  it("keeps any label of a dropdown, the signs it uses itself too", () => {
    const options = [{ label: "50%, a=b; c:d \"e\" {f}", color: "red" as const }, { label: "រួចរាល់", color: "green" as const }];
    const text = writeTableDropdowns([{ column: 3, options }]);
    expect(text).not.toMatch(/["{}]/);
    expect(readTableDropdowns(text)).toEqual([{ column: 3, options }]);
  });

  it("refuses an empty, long, repeated or uncoloured option", () => {
    for (const wrong of ["", "1:", "1: =red", `1:${"x".repeat(41)}=red`, "1:a=red,a=blue", "1:a=pink", "1:a=red;1:b=red", "0:a=red"]) expect(readTableDropdowns(wrong), wrong).toBeNull();
  });
});

describe("the server's check", () => {
  it("stores one spelling, whatever order the file has", async () => {
    const { markdown, problems } = await check(`dropdowns="2:Done=green,To do" fills="2.2:red, 1.1:blue"`);
    expect(problems).toEqual([]);
    expect(markdown).toContain(`::table{dropdowns="2:Done=green,To do=gray" fills="1.1:blue,2.2:red"}`);
    expect((await checkMarkdown({ markdown, lessonId: LESSON })).markdown).toBe(markdown);
  });

  it.each([`widths="1"`, `layout="wide"`, `borders="red"`, `fills="1.1:url(x)"`, `dropdowns="x"`])("refuses %s", async (props) => {
    expect((await check(props)).problems).toMatchObject([{ code: "ATTRIBUTE_INVALID", element: "table" }]);
  });

  it.each([
    [`widths="120"`, `widths: 120`],
    [`widths="120,120,120"`, `widths: 120,120,120`],
    [`fills="1.1:blue,3.1:red"`, `fills: 1.1:blue,3.1:red`],
    [`fills="2.3:red"`, `fills: 2.3:red`],
    [`dropdowns="3:a=red"`, `dropdowns: 3:a=red`],
    [`layout="fit" widths="120,200"`, `widths: 120,200`],
  ])("refuses %s, which doesn't fit the table, in a save and in the public check", async (props, detail) => {
    const problems = [{ code: "ATTRIBUTE_INVALID", element: "table", detail }];
    expect((await check(props)).problems).toEqual(problems);
    expect((await checkFormatMarkdown({ markdown: table(props) })).problems).toEqual(problems);
  });

  it.each([`widths="120,200" layout="full" fills="1.1:blue,2.2:red" dropdowns="2:a=red"`, `layout="fit" fills="2.2:red"`])("takes %s, which fits", async (props) => {
    expect((await check(props)).problems).toEqual([]);
    expect((await checkFormatMarkdown({ markdown: table(props) })).problems).toEqual([]);
  });

  it("counts the rows and columns of a table inside a list, a note, and one that is only a header", async () => {
    for (const markdown of [
      `- item\n\n  ::table{fills="2.1:red" widths="100"}\n  | A |\n  | - |\n  | 1 |\n  ::\n`,
      `:::note\n::table{fills="2.1:red" widths="100"}\n| A |\n| - |\n| 1 |\n::\n:::\n`,
      `::table{fills="1.1:red" widths="100"}\n| A |\n| - |\n::\n`,
    ]) expect((await checkMarkdown({ markdown, lessonId: LESSON })).problems, markdown).toEqual([]);
  });

  it.each([`style="position:fixed"`, `class="x"`, `onclick="x"`])("still refuses %s", async (props) => {
    expect((await check(props)).problems).toMatchObject([{ code: "ATTRIBUTE_NOT_ALLOWED", element: "table" }]);
  });

  it("reads <br> as a line break in a cell only, and any other HTML as text", async () => {
    const { markdown, nodes } = await checkMarkdown({ markdown: "a <br> b\n\n| a <br/> b | <b>x</b> |\n| - | - |\n", lessonId: LESSON });
    expect(nodes[0]).toEqual(["p", {}, "a <br> b"]);
    expect(JSON.stringify(nodes[1])).toContain(`["th",{},"a",["br",{}],"b"],["th",{},"<b>x</b>"]`);
    expect(markdown).toContain("| a<br>b |");
  });
});

describe("sorting", () => {
  it("sorts numbers as numbers, words without their case, and keeps empty cells last", () => {
    expect(sortedRows({ values: ["10", "9", "", "-1,200.5"], direction: "ascending" })).toEqual([3, 1, 0, 2]);
    expect(sortedRows({ values: ["10", "9", "", "-1,200.5"], direction: "descending" })).toEqual([0, 1, 3, 2]);
    expect(sortedRows({ values: ["$20", "$3"], direction: "ascending" })).toEqual([1, 0]);
    expect(sortedRows({ values: ["b", "A", "Item 10", "Item 9"], direction: "ascending" })).toEqual([1, 0, 3, 2]);
  });

  it("keeps the order of rows with the same value, both ways", () => {
    expect(sortedRows({ values: ["a", "b", "a"], direction: "ascending" })).toEqual([0, 2, 1]);
    expect(sortedRows({ values: ["a", "b", "a"], direction: "descending" })).toEqual([1, 0, 2]);
  });

  it("puts a dropdown's rows in the order of its options", () => {
    expect(sortedRows({ values: ["Done", "To do", "Other"], direction: "ascending", order: ["To do", "Done"] })).toEqual([1, 0, 2]);
  });
});

describe("widths", () => {
  it("gives the room to the next column when the table keeps its width, and never makes one too narrow", () => {
    expect(resizeColumn({ widths: [200, 200, 200], column: 0, delta: 50, keepTotal: true })).toEqual([250, 150, 200]);
    expect(resizeColumn({ widths: [200, 200], column: 0, delta: 500, keepTotal: true })).toEqual([352, 48]);
    expect(resizeColumn({ widths: [200, 200], column: 0, delta: -500, keepTotal: false })).toEqual([48, 200]);
    expect(resizeColumn({ widths: [200, 200], column: 1, delta: 30, keepTotal: true })).toEqual([200, 230]);
  });

  it("spreads and shrinks them", () => {
    expect(evenWidths([100, 300])).toEqual([200, 200]);
    expect(widthsWithin({ widths: [600, 200], room: 400 })).toEqual([300, 100]);
    expect(widthsWithin({ widths: [100, 200], room: 400 })).toEqual([100, 200]);
  });
});
