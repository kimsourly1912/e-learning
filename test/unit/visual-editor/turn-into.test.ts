// @vitest-environment happy-dom
import type { Editor } from "@tiptap/core";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import { afterEach, describe, expect, it } from "vitest";
import { checkMarkdown } from "#server/features/courses/markdown.rules";
import { parseDocumentMarkdown } from "#shared/documents/markdown";
import { TURN_INTO_TARGETS, TurnIntoExtension, documentToMarkdown, openDocument, tiptapToComark, normalizeDocument, turnIntoTargets } from "../../../app/features/documents/editor/index.ts";
import { BLOCK_FIXTURES } from "./block-fixtures";
import { testEditor } from "./editor";

// Turn into (M25, decision 0065). Each turn runs in a real editor, is saved and opened again: the Markdown must read back
// as the same Comark tree, and the server must store it unchanged. A refused turn changes nothing.

const LESSON = "0190a3b2-1c2d-7e3f-8a4b-5c6d7e8f9a0b";
const IDS = TURN_INTO_TARGETS.map((target) => target.id);
const CALLOUTS = ["note", "tip", "warning", "caution"];
const except = (...ids: string[]) => IDS.filter((id) => !ids.includes(id));

let editor: Editor;
let opened = false;
afterEach(() => {
  if (opened) editor.destroy();
  opened = false;
});

async function open(markdown: string) {
  const lesson = await openDocument({ markdown });
  if (!lesson.ok) throw new Error("didn't open");
  editor = testEditor({ content: lesson.content, extensions: [TurnIntoExtension] });
  opened = true;
}

/** Where the first text with these words starts. */
function textAt(words: string) {
  let found = -1;
  editor.state.doc.descendants((node, pos) => {
    if (found === -1 && node.isText && node.text!.includes(words)) found = pos + node.text!.indexOf(words);
  });
  if (found === -1) throw new Error(`No text "${words}"`);
  return found;
}

/** Where the text block with these words starts. */
function lineAt(words: string) {
  return editor.state.doc.resolve(textAt(words)).before();
}

/** A tree to compare: the parser gives every heading an `id` made from its words, which the editor never keeps. */
const json = (value: unknown) => JSON.parse(JSON.stringify(value), (key, each: unknown) => (key === "id" ? undefined : each)) as unknown;

/** Saves, and checks that it opens as the same lesson and that the server stores it unchanged. */
async function saved() {
  const doc = editor.getJSON();
  const result = await documentToMarkdown({ doc });
  if (!result.ok) throw new Error(result.problems.join("; "));
  const { markdown } = result;
  if (markdown.trim() === "") return "";
  const { nodes } = tiptapToComark({ doc: normalizeDocument({ doc }) });
  expect(json((await parseDocumentMarkdown(markdown)).nodes)).toEqual(json(nodes));
  expect(await openDocument({ markdown })).toMatchObject({ ok: true, locked: 0 });
  const checked = await checkMarkdown({ markdown, lessonId: LESSON });
  // The fixtures' pictures belong to another lesson.
  expect(checked.problems.filter((problem) => problem.code !== "IMAGE_NOT_ALLOWED")).toEqual([]);
  if (checked.problems.length === 0) expect(checked.markdown).toBe(markdown);
  return markdown;
}

function allowed(pos?: number) {
  return turnIntoTargets({ editor, pos }).map((target) => target.id);
}

/** Every target is refused for the block at `pos`, and trying changes nothing. */
function expectRefused(options: { pos: number; targets?: string[] }) {
  const { pos, targets = IDS } = options;
  const before = editor.state;
  for (const target of targets) {
    expect(editor.can().turnInto({ target, pos }), target).toBe(false);
    expect(editor.commands.turnInto({ target, pos }), target).toBe(false);
  }
  expect(editor.state.doc.eq(before.doc)).toBe(true);
  expect(editor.state.selection.eq(before.selection)).toBe(true);
}

describe("the targets", () => {
  it("are the catalog's text, list and callout blocks, in its order", () => {
    expect(IDS).toEqual(["paragraph", "heading-2", "heading-3", "heading-4", "bullet-list", "numbered-list", "task-list", "quote", ...CALLOUTS]);
    expect(TURN_INTO_TARGETS[0]).toEqual({ id: "paragraph", group: "text", label: "Text", icon: "i-lucide-pilcrow" });
  });

  it.each([
    ["Text.\n", except("paragraph")],
    ["### Text\n", except("heading-3")],
    ["- one\n", except("bullet-list")],
    ["1. one\n", except("numbered-list")],
    ["- [ ] one\n", except("task-list")],
    ["> one\n", except("quote")],
    ["::tip\none\n::\n", except("tip")],
    // More than one line can't become one heading.
    ["- one\n- two\n", except("bullet-list", "heading-2", "heading-3", "heading-4")],
    ["::tip\none\n\ntwo\n::\n", except("tip", "heading-2", "heading-3", "heading-4")],
    // A list with both kinds can become either.
    ["- one\n- [ ] two\n", except("heading-2", "heading-3", "heading-4")],
    // A quote with code has no list form: code can't start an item.
    ["> one\n>\n> ```ts\n> x\n> ```\n", ["paragraph", ...CALLOUTS]],
  ])("of %j", async (markdown, expected) => {
    await open(markdown);
    expect(allowed(0)).toEqual(expected);
  });
});

describe("each turn", () => {
  it.each([
    ["paragraph", "Two **bold** words\n"],
    ["heading-2", "## Two **bold** words\n"],
    ["heading-3", "### Two **bold** words\n"],
    ["heading-4", "#### Two **bold** words\n"],
    ["bullet-list", "- Two **bold** words\n"],
    ["numbered-list", "1. Two **bold** words\n"],
    ["task-list", "- [ ] Two **bold** words\n"],
    ["quote", "> Two **bold** words\n"],
    ...CALLOUTS.map((name) => [name, `::${name}\nTwo **bold** words\n::\n`]),
  ])("text to %s and back", async (target, markdown) => {
    await open(target === "paragraph" ? "## Two **bold** words\n" : "Two **bold** words\n");
    expect(editor.commands.turnInto({ target, pos: 0 })).toBe(true);
    expect(await saved()).toBe(markdown);
    if (target === "paragraph") return;
    expect(editor.commands.turnInto({ target: "paragraph", pos: 0 })).toBe(true);
    expect(await saved()).toBe("Two **bold** words\n");
  });

  it("a callout to another keeps everything in it", async () => {
    await open("::tip\nOne.\n\n- a\n- b\n\n```ts\nx\n```\n::\n");
    for (const name of ["warning", "note", "caution", "tip"]) {
      const inside = editor.state.doc.child(0).content;
      expect(editor.commands.turnInto({ target: name, pos: 0 })).toBe(true);
      expect(editor.state.doc.child(0).type.name).toBe(name);
      expect(editor.state.doc.child(0).content.eq(inside)).toBe(true);
      await saved();
    }
  });

  it("a list to text keeps every item, nested ones too, as a paragraph", async () => {
    await open("- one\n- two\n  - nested\n- [x] three\n");
    editor.commands.turnInto({ target: "paragraph", pos: 0 });
    expect(await saved()).toBe("one\n\ntwo\n\nnested\n\nthree\n");
  });

  it("one list kind to another keeps the items and what is nested in them", async () => {
    await open("- one\n- two\n  - nested\n");
    editor.commands.turnInto({ target: "numbered-list", pos: 0 });
    expect(await saved()).toBe("1. one\n2. two\n   - nested\n");
    editor.commands.turnInto({ target: "task-list", pos: 0 });
    expect(await saved()).toBe("- [ ] one\n- [ ] two\n  - nested\n");
  });

  it("a mixed list to tasks keeps what is ticked", async () => {
    await open("- one\n- [x] two\n");
    editor.commands.turnInto({ target: "task-list", pos: 0 });
    expect(await saved()).toBe("- [ ] one\n- [x] two\n");
  });

  it("a soft line break becomes a space in a heading, which is one line", async () => {
    await open("One\ntwo\nthree\n");
    editor.commands.turnInto({ target: "heading-2", pos: 0 });
    expect(await saved()).toBe("## One two three\n");
  });

  it("refuses a heading for a hard line break, which shows as two lines, and changes nothing", async () => {
    for (const body of ["One  \ntwo\n", "One\\\ntwo\n"]) {
      await open(body);
      const before = editor.getJSON();
      expect(editor.can().turnInto({ target: "heading-2", pos: 0 })).toBe(false);
      expect(editor.commands.turnInto({ target: "heading-2", pos: 0 })).toBe(false);
      expect(editor.getJSON()).toEqual(before);
    }
  });

  it("joins a list to the lists of its kind around it, as Markdown reads them", async () => {
    await open("- one\n\ntwo\n\n- three\n");
    editor.commands.setTextSelection(textAt("two") + 1);
    editor.commands.turnInto({ target: "bullet-list" });
    expect(editor.state.doc.childCount).toBe(1);
    expect(editor.state.selection.from).toBe(textAt("two") + 1);
    expect(await saved()).toBe("- one\n- two\n- three\n");
  });
});

describe("the block, the cursor and undo", () => {
  it("without a position, turns the top-level block with the cursor", async () => {
    await open("First.\n\n::tip\nInside.\n::\n");
    editor.commands.setTextSelection(textAt("Inside"));
    expect(allowed()).toEqual(except("tip"));
    editor.commands.turnInto({ target: "note" });
    expect(await saved()).toBe("First.\n\n::note\nInside.\n::\n");
  });

  it("keeps the selected words selected, and leaves a cursor in another block alone", async () => {
    await open("- one\n- two\n\nAfter.\n");
    editor.commands.setTextSelection({ from: textAt("two") + 1, to: textAt("two") + 3 });
    editor.commands.turnInto({ target: "paragraph" });
    const { from, to } = editor.state.selection;
    expect(editor.state.doc.textBetween(from, to)).toBe("wo");
    editor.commands.setTextSelection(textAt("After") + 2);
    editor.commands.turnInto({ target: "tip", pos: 0 });
    expect(editor.state.selection.from).toBe(textAt("After") + 2);
  });

  it("puts the cursor in the text of a block that was selected whole", async () => {
    await open("Before.\n\nText.\n");
    const pos = lineAt("Text.");
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, pos)));
    editor.commands.turnInto({ target: "warning" });
    expect(editor.state.selection).toBeInstanceOf(TextSelection);
    expect(editor.state.selection.$from.parent.textContent).toBe("Text.");
  });

  it("is one undo step, apart from what was typed just before", async () => {
    await open("- one\n\ntwo\n");
    editor.commands.insertContentAt(textAt("two") + 3, " more");
    const typed = editor.state.doc;
    editor.commands.turnInto({ target: "bullet-list", pos: lineAt("two") });
    expect(editor.state.doc.childCount).toBe(1);
    editor.commands.undo();
    expect(editor.state.doc.eq(typed)).toBe(true);
  });

  it("asking what is allowed changes nothing", async () => {
    await open("Text.\n");
    const before = editor.state;
    allowed(0);
    expect(editor.state).toBe(before);
  });
});

describe("refused, with nothing changed", () => {
  it.each([
    ["a code block", BLOCK_FIXTURES["code-block"]![0]!],
    ["a diagram", BLOCK_FIXTURES.diagram![0]!],
    ["a table", BLOCK_FIXTURES.table![0]!],
    ["an image", BLOCK_FIXTURES.image![0]!],
    ["a video", BLOCK_FIXTURES.video![0]!],
    ["a divider", "---\n"],
    ["tabs", BLOCK_FIXTURES.tabs![0]!],
    ["a code group", BLOCK_FIXTURES["code-group"]![0]!],
    ["steps", BLOCK_FIXTURES.steps![0]!],
    ["a prompt", BLOCK_FIXTURES.prompt![0]!],
    ["a collapsible", BLOCK_FIXTURES.collapsible![0]!],
  ])("%s", async (_name, markdown) => {
    await open(markdown);
    expect(allowed(0)).toEqual([]);
    expectRefused({ pos: 0 });
  });

  it("a locked block", async () => {
    await open(':::tabs-item{label="Loose"}\nText\n:::\n');
    expect(editor.state.doc.child(0).type.name).toBe("lockedBlock");
    expectRefused({ pos: 0 });
  });

  it("the text of a table cell", async () => {
    await open("| Head |\n| ---- |\n| Cell |\n");
    expectRefused({ pos: lineAt("Head") });
    expectRefused({ pos: lineAt("Cell") });
  });

  it("a tab, but not the text in one", async () => {
    await open('::tabs\n:::tabs-item{label="One"}\nText\n:::\n::\n');
    expectRefused({ pos: 1 });
    expect(allowed(lineAt("Text"))).toEqual(except("paragraph"));
    editor.commands.turnInto({ target: "bullet-list", pos: lineAt("Text") });
    await saved();
  });

  it("a list item, and its first line, which must stay text", async () => {
    await open("- one\n- two\n");
    expectRefused({ pos: 1 });
    expectRefused({ pos: lineAt("two") });
  });

  it("a heading, a quote or a callout in a list item, which Markdown doesn't always read back", async () => {
    await open("- one\n\n  more\n- two\n");
    expect(allowed(lineAt("more"))).toEqual(["bullet-list", "numbered-list", "task-list"]);
  });

  it("a task list from items with two paragraphs, which Markdown can't hold", async () => {
    await open("- one\n\n  more\n- two\n");
    expectRefused({ pos: 0, targets: ["task-list"] });
  });

  it("a second paragraph in a task, from a list nested in it", async () => {
    await open("- [ ] one\n  - nested\n");
    const nested = editor.state.doc.resolve(lineAt("nested")).before(-1);
    expect(editor.state.doc.nodeAt(nested)!.type.name).toBe("bulletList");
    expectRefused({ pos: nested, targets: ["paragraph"] });
    expect(allowed(nested)).toContain("numbered-list");
  });

  it("the kind it already is, an unknown target, and a place with no block", async () => {
    await open("Text.\n");
    expectRefused({ pos: 0, targets: ["paragraph", "table", "nope"] });
    expectRefused({ pos: editor.state.doc.content.size });
    expectRefused({ pos: -1 });
  });
});

describe("every turn the menu offers can be saved", () => {
  const NEIGHBOURS = [
    ["alone", "", ""],
    ["between bullet lists", "- before\n\n", "\n- after\n"],
    ["between loose lists with tasks", "- before\n\n  more\n- [ ] task\n\n", "\n- [ ] after\n"],
    ["between numbered lists", "1. before\n\n", "\n1. after\n"],
    ["between quotes", "> before\n\n", "\n> after\n"],
  ] as const;

  it.each(NEIGHBOURS)("for every block of the catalog's examples, %s", async (_name, before, after) => {
    const broken: string[] = [];
    let turns = 0;
    for (const fixture of Object.values(BLOCK_FIXTURES).flat()) {
      // `#` is stored as `##`, and only a stored lesson opens whole.
      const markdown = `${before}${fixture.replace(/^# /, "## ")}${after}`;
      if (opened) editor.destroy();
      await open(markdown);
      const { doc } = editor.state;
      const positions: number[] = [];
      // Alone: blocks at any depth. With neighbours: the blocks between them.
      doc.descendants((node, pos, parent) => {
        const between = parent === doc && pos > 0 && pos + node.nodeSize < doc.content.size;
        if (node.isBlock && (before === "" || between)) positions.push(pos);
        return before === "";
      });
      const content = editor.getJSON();
      if (!(await documentToMarkdown({ doc: content })).ok) throw new Error(`can't be saved as it is: ${markdown}`);
      for (const pos of positions) {
        for (const target of allowed(pos)) {
          turns += 1;
          editor.commands.turnInto({ target, pos });
          try {
            editor.state.doc.check();
            await saved();
          } catch (error) {
            broken.push(`${JSON.stringify(markdown)} @${pos} -> ${target}: ${String(error).slice(0, 300)}`);
          }
          editor.commands.setContent(content);
        }
      }
    }
    expect(broken).toEqual([]);
    expect(turns).toBeGreaterThan(150);
  }, 120_000);
});
