// @vitest-environment happy-dom
import type { Editor, JSONContent } from "@tiptap/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildDocumentTree } from "#server/features/courses/document-tree.rules";
import { CODE_LANGUAGES, codeGrammar } from "#shared/documents";
import { CodeColorsExtension, documentToMarkdown, openDocument } from "../../../app/features/documents/editor/index.ts";
import type { HighlightCode } from "../../../app/features/documents/editor/index.ts";
import { highlightCode } from "../../../app/features/documents/editor/code-highlighter.ts";
import { testEditor } from "./editor";

// Code colours in the editor (M24, decision 0064): the learner's colours, as decorations that never touch the document.

const code = (language: string | null, text: string): JSONContent => ({ type: "codeBlock", attrs: { language }, content: [{ type: "text", text }] });

let editor: Editor;
afterEach(() => editor?.destroy());

function open(options: { content: JSONContent[]; highlight?: HighlightCode }) {
  const { content, highlight = highlightCode } = options;
  const spy = vi.fn(highlight);
  editor = testEditor({ content: { type: "doc", content }, extensions: [CodeColorsExtension.configure({ highlight: spy })] });
  return spy;
}

/** The coloured pieces of the n-th code block, as [text, style] (the browser writes a style its own way). */
function coloured(index = 0) {
  const block = editor.view.dom.querySelectorAll("pre")[index]!;
  return [...block.querySelectorAll<HTMLElement>("span[style]")].map((span) => [span.textContent, span.getAttribute("style")!.replace(/\s|;$/g, "").toLowerCase()]);
}

describe("code colours", () => {
  it("shows the colours the server saves for learners", async () => {
    const text = "// hi\nconst a: number = 1;\n";
    open({ content: [code("ts", text)] });
    await vi.waitFor(() => expect(coloured().length).toBeGreaterThan(3));
    const server = JSON.stringify(buildDocumentTree([["pre", { language: "ts" }, ["code", {}, text]]]).nodes);
    const expected = [...server.matchAll(/\{"style":"([^"]+)"\},"([^"]+)"/g)].map((match) => [match[2], match[1]!.toLowerCase()]);
    expect(expected.length).toBeGreaterThan(3);
    expect(coloured()).toEqual(expected);
  });

  it("changes no document content, no undo step, and tells nobody the lesson changed", async () => {
    const content = [code("ts", "const a = 1;"), code("sql", "select 1;")];
    open({ content });
    const before = JSON.stringify(editor.getJSON());
    const updated = vi.fn();
    editor.on("update", updated);
    await vi.waitFor(() => expect(coloured(1).length).toBeGreaterThan(0));
    expect(JSON.stringify(editor.getJSON())).toBe(before);
    expect(updated).not.toHaveBeenCalled();
    expect(editor.can().undo()).toBe(false);
  });

  it("highlights again only the block that changed, once the typing pauses", async () => {
    const highlight = open({ content: [code("ts", "const a = 1;"), code("ts", "const b = 2;")] });
    await vi.waitFor(() => expect(coloured(1).length).toBeGreaterThan(0));
    expect(highlight).toHaveBeenCalledTimes(2);
    for (const letter of ["x", "y", "z"]) {
      editor.commands.insertContentAt(1, letter);
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    // The old colours stay with their text meanwhile.
    expect(coloured().length).toBeGreaterThan(0);
    await vi.waitFor(() => expect(highlight).toHaveBeenCalledTimes(3));
    expect(highlight).toHaveBeenLastCalledWith({ code: "zyxconst a = 1;", grammar: "typescript" });
    await new Promise((resolve) => setTimeout(resolve, 350));
    expect(highlight).toHaveBeenCalledTimes(3);
    expect(coloured(1).length).toBeGreaterThan(0);
  });

  it("gives a diagram, plain text and no language no colours, and takes them off when the language changes to one", async () => {
    const highlight = open({ content: [code("mermaid", "flowchart LR"), code("text", "const a"), code(null, "const a"), code("ts", "const a = 1;")] });
    await vi.waitFor(() => expect(coloured(3).length).toBeGreaterThan(0));
    expect(highlight).toHaveBeenCalledTimes(1);
    expect([coloured(0), coloured(1), coloured(2)]).toEqual([[], [], []]);
    editor.commands.setTextSelection(editor.state.doc.content.size - 2);
    editor.commands.updateAttributes("codeBlock", { language: "text" });
    await vi.waitFor(() => expect(coloured(3)).toEqual([]));
  });

  it("shows plain text when a language can't load, and still colours the others", async () => {
    const highlight: HighlightCode = (options) => (options.grammar === "sql" ? Promise.reject(new Error("gone")) : highlightCode(options));
    open({ content: [code("sql", "select 1;"), code("ts", "const a = 1;")], highlight });
    await vi.waitFor(() => expect(coloured(1).length).toBeGreaterThan(0));
    expect(coloured(0)).toEqual([]);
    expect(editor.view.dom.textContent).toContain("select 1;");
  });

  it("has a grammar that loads for every language but text and mermaid", async () => {
    expect(CODE_LANGUAGES.filter((language) => !codeGrammar(language))).toEqual(["text", "mermaid"]);
    for (const grammar of new Set(CODE_LANGUAGES.map(codeGrammar))) if (grammar) expect((await highlightCode({ code: "a: 1", grammar })).length, grammar).toBeGreaterThan(0);
  });
});

describe("a code block's language", () => {
  it.each(["sql", "mermaid", "text", null])("changed to %s, saves and opens the same", async (language) => {
    const opened = await openDocument({ markdown: "```ts [a.ts] {1}\nconst a = 1;\n```\n" });
    if (!opened.ok) throw new Error("didn't open");
    editor = testEditor({ content: opened.content });
    editor.commands.setTextSelection(2);
    expect(editor.commands.updateAttributes("codeBlock", { language })).toBe(true);
    const result = await documentToMarkdown({ doc: editor.getJSON() });
    if (!result.ok) throw new Error(result.problems.join("; "));
    expect(result.markdown.startsWith(`\`\`\`${language ?? ""}`)).toBe(true);
    expect(await openDocument({ markdown: result.markdown })).toEqual({ ok: true, locked: 0, content: editor.getJSON() });
  });
});
