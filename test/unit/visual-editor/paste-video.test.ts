// @vitest-environment happy-dom
import type { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { documentToMarkdown, editorBehaviour, openDocument, pastedVideo } from "../../../app/features/documents/editor/index.ts";
import { testEditor } from "./editor";

// A pasted YouTube or Vimeo address (M25, decision 0065), in the editor with all its paste rules: alone on an empty
// top-level line it becomes a video block, anywhere else it stays a link.

const YOUTUBE = "https://www.youtube.com/watch?v=dQw4w9WgXcQ";

let editor: Editor;
afterEach(() => editor.destroy());

async function open(markdown: string) {
  const opened = await openDocument({ markdown });
  if (!opened.ok) throw new Error("didn't open");
  editor = testEditor({ content: opened.content, extensions: editorBehaviour({ onProblems: vi.fn() }) });
  editor.view.dispatch(editor.state.tr.setMeta("addToHistory", false));
}

/** Pastes as the browser does: the event goes to the editor's own element. */
function paste(text: string) {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", { value: { getData: (type: string) => (type === "text/plain" ? text : ""), files: [], items: [], types: ["text/plain"] } });
  editor.view.dom.dispatchEvent(event);
}

const blocks = () => (editor.getJSON().content ?? []).map((block) => block.type);

/** The one link in the text: its words and address. */
function link() {
  const found: { text: string; href: unknown }[] = [];
  editor.state.doc.descendants((node) => {
    const mark = node.marks.find((each) => each.type.name === "link");
    if (mark) found.push({ text: node.text!, href: mark.attrs.href });
  });
  return found;
}

describe("on an empty top-level line", () => {
  it.each([
    [YOUTUBE, "youtube", "dQw4w9WgXcQ"],
    [` ${YOUTUBE}\n`, "youtube", "dQw4w9WgXcQ"],
    ["https://youtu.be/dQw4w9WgXcQ?t=42", "youtube", "dQw4w9WgXcQ"],
    ["https://vimeo.com/123456789", "vimeo", "123456789"],
  ])("%j becomes a video block without a title, and typing goes on after it", async (text, provider, id) => {
    await open("");
    paste(text);
    expect(editor.getJSON().content![0]).toEqual({ type: "videoEmbed", attrs: { provider, id, title: null } });
    editor.commands.insertContent("Next");
    expect(blocks().slice(0, 2)).toEqual(["videoEmbed", "paragraph"]);
    const result = await documentToMarkdown({ doc: editor.getJSON() });
    expect(result).toMatchObject({ ok: true });
    expect(await openDocument({ markdown: result.ok ? result.markdown : "" })).toMatchObject({ ok: true, locked: 0 });
  });

  it("keeps the blocks around it, and undo gives the pasted text back, then the empty line", async () => {
    await open("Before.\n\nAfter.\n");
    editor.commands.setTextSelection(8);
    editor.commands.splitBlock();
    expect(editor.state.selection.$from.parent.childCount).toBe(0);
    const empty = editor.state.doc;
    paste(YOUTUBE);
    expect(blocks().slice(0, 3)).toEqual(["paragraph", "videoEmbed", "paragraph"]);
    expect(editor.state.doc.textContent).toBe("Before.After.");
    editor.commands.undo();
    expect(blocks()).not.toContain("videoEmbed");
    expect(link()).toEqual([{ text: YOUTUBE, href: YOUTUBE }]);
    editor.commands.undo();
    expect(editor.state.doc.textContent).toBe(empty.textContent);
  });
});

describe("anywhere else, it pastes as before", () => {
  it.each([
    ["inside text", "Watch this.\n", 6],
    ["in an empty list item", "- one\n-\n", 9],
    ["in an empty callout", "::tip\n::\n", 2],
    ["in a table cell", "| Head |\n| ---- |\n|      |\n", 13],
  ])("%s", async (_name, markdown, at) => {
    await open(markdown);
    editor.commands.setTextSelection(at);
    paste(YOUTUBE);
    expect(JSON.stringify(editor.getJSON())).not.toContain("videoEmbed");
    expect(link()).toEqual([{ text: YOUTUBE, href: YOUTUBE }]);
  });

  it("over selected words, which it links", async () => {
    await open("Watch\n");
    editor.commands.setTextSelection({ from: 1, to: 6 });
    paste(YOUTUBE);
    expect(link()).toEqual([{ text: "Watch", href: YOUTUBE }]);
  });

  it("an address that is no video", async () => {
    await open("");
    paste("https://example.com/watch?v=dQw4w9WgXcQ");
    expect(blocks()).not.toContain("videoEmbed");
    expect(link()).toHaveLength(1);
  });

  it.each(["hello_world", "123456789", `Watch ${YOUTUBE}`, `${YOUTUBE} now`, `${YOUTUBE}\n${YOUTUBE}`, "https://www.youtube.com/@channel", "youtube.com/watch?v=dQw4w9WgXcQ"])("%j isn't one video address", (text) => {
    expect(pastedVideo(text)).toBeNull();
  });
});
