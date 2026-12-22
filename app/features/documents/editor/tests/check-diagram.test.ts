import { describe, expect, it, vi } from "vitest";
import { INSERTABLE_BLOCKS } from "#shared/documents/blocks";
import { checkDiagram } from "~/features/documents/editor/check-diagram";
import { CodeColorsExtension } from "~/features/documents/editor";
import * as loader from "~/features/documents/utils/load-mermaid";

// The diagram error line (M24, decision 0064), with the real Mermaid: a plain message, on the line the author sees.

const BROKEN = "  A[Start --> C\n  C --> D\n";

describe("checking a diagram's text", () => {
  it("passes every diagram the menu inserts", async () => {
    const diagrams = INSERTABLE_BLOCKS.filter((block) => block.insert?.snippet?.startsWith("```mermaid\n"));
    expect(diagrams.map((block) => block.id)).toEqual(["diagram", "flowchart", "sequence-diagram", "erd"]);
    for (const block of diagrams) expect(await checkDiagram(block.insert!.snippet!.replace(/^```mermaid\n|\n```\n$/g, "")), block.id).toEqual({ ok: true });
  });

  it.each([
    ["the piece that never closes, not the end of the text", `flowchart LR\n${BROKEN}`, 2],
    ["comments and blank lines, which Mermaid doesn't count", `%% one\n\n%% two\nflowchart LR\n  %% three\n${BROKEN}`, 6],
    ["a comment with a blank line before it, inside the diagram", `flowchart LR\n\n  %% note\n${BROKEN}`, 4],
    ["front matter", `---\ntitle: X\n---\nflowchart LR\n${BROKEN}`, 5],
    ["settings on one line", `%%{init: {"theme": "dark"}}%%\nflowchart LR\n${BROKEN}`, 3],
    ["settings on more lines, after the first line", `flowchart LR\n%%{init: {\n  "theme": "dark"\n}}%%\n${BROKEN}`, 5],
    ["Windows line ends", `flowchart LR\r\n  A --> B\r\n${BROKEN.replaceAll("\n", "\r\n")}`, 3],
  ])("counts the author's lines: %s", async (_name, text, line) => {
    expect(await checkDiagram(text)).toEqual({ ok: false, line, message: `Line ${line} can't be read: A[Start --> C` });
  });

  it("reads the errors of both of Mermaid's parsers, and never shows their token names", async () => {
    expect(await checkDiagram("sequenceDiagram\n  A->>B: hi\n  A->>B\n")).toEqual({ ok: false, line: 3, message: "Line 3 can't be read: A->>B" });
    expect(await checkDiagram('pie\n  "Dogs" : 3\n  "Cats" 4\n')).toEqual({ ok: false, line: 3, message: 'Line 3 can\'t be read: "Cats" 4' });
    expect(await checkDiagram('pie\n  "Dogs" : 3\n  @@\n')).toMatchObject({ ok: false, line: 3 });
  });

  it("says what is missing when there is no line to name, or no kind of diagram", async () => {
    expect(await checkDiagram(" \n")).toEqual({ ok: false, message: "This diagram is empty." });
    expect(await checkDiagram("%% a note\nflowchrt LR\n  A --> B")).toMatchObject({ ok: false, line: 2, message: expect.stringContaining("Start with the kind of diagram") });
    expect(await checkDiagram("---\ntitle: [x\n---\nflowchart LR\n  A --> B")).toMatchObject({ ok: false, message: expect.stringContaining("between the --- lines") });
    expect(await checkDiagram("gitGraph\n  commit\n  checkout nope\n")).toMatchObject({ ok: false, message: expect.stringContaining("This diagram can't be drawn: ") });
  });

  it("doesn't blame the text when Mermaid can't load", async () => {
    vi.spyOn(loader, "loadMermaid").mockRejectedValueOnce(new Error("offline"));
    expect(await checkDiagram("flowchart LR\n  A --> B")).toMatchObject({ ok: false, message: expect.stringContaining("right now") });
  });
});

it("the editor's own highlighter loads on demand in the browser", async () => {
  const tokens = await CodeColorsExtension.options.highlight({ code: "const a = 1;", grammar: "typescript" });
  expect(tokens[0]).toEqual({ from: 0, to: 5, style: expect.stringMatching(/^--shiki-light:#\w+;--shiki-dark:#\w+$/) });
});
