import { describe, expect, it } from "vitest";
import { DOCUMENT_BLOCKS } from "#shared/documents/blocks";
import { checkMarkdown } from "#server/features/courses/markdown.rules";
import {
  SLASH_ITEMS,
  comarkToTiptap,
  documentSchema,
  documentToMarkdown,
  openDocument,
  slashItemContent,
  tiptapToComark,
} from "../../../app/features/documents/editor/index.ts";
import { roundTrip } from "./round-trip";

// The visual editor keeps what it can't edit (M17, decision 0051; decision 0052): every lesson opens, a block it can't
// hold or would change opens as a locked block with the reason, and nothing is dropped or quietly rewritten.

const LESSON = "0190a3b2-1c2d-7e3f-8a4b-5c6d7e8f9a0b";

/** The locked blocks of an opened lesson: their reasons, in order. */
function lockedReasons(result: Awaited<ReturnType<typeof openDocument>>) {
  if (!result.ok) throw new Error(`didn't open: ${result.problems.join("; ")}`);
  return (result.content.content ?? []).filter((block) => block.type === "lockedBlock").map((block) => String(block.attrs?.reason));
}

/** Opens `markdown`, adds a paragraph at the end as an author would, and saves. */
async function openEditAndSave(markdown: string) {
  const opened = await openDocument({ markdown });
  if (!opened.ok) throw new Error("didn't open");
  const doc = { ...opened.content, content: [...(opened.content.content ?? []), { type: "paragraph", content: [{ type: "text", text: "Added." }] }] };
  return documentToMarkdown({ doc });
}

describe("unknown-block guard", () => {
  it("refuses an element the catalog doesn't have", () => {
    const { problems } = comarkToTiptap({ nodes: [["chart", {}, "data"]] });
    expect(problems).toEqual(['"chart" has no visual form']);
  });

  it("refuses an inline element it can't map", () => {
    expect(comarkToTiptap({ nodes: [["p", {}, "a ", ["span", {}, "b"]]] }).problems).toEqual(['"span" can\'t sit inside text']);
  });

  it("refuses a prop the editor would drop", () => {
    expect(comarkToTiptap({ nodes: [["p", { class: "big" }, "text"]] }).problems).toEqual(['"p" has a "class" setting the visual editor can\'t keep']);
    expect(comarkToTiptap({ nodes: [["a", { href: "https://a.b", title: "t" }, "x"]] }).problems).toContain('"a" has a "title" setting the visual editor can\'t keep');
  });

  it("refuses a comment", () => {
    expect(comarkToTiptap({ nodes: [[null, {}, "hidden"]] as never }).problems).toEqual(["a comment"]);
  });

  it("locks an element in a place the schema doesn't allow (a tab outside tabs), and keeps the rest editable", async () => {
    const markdown = '## Before\n\n:::tabs-item{label="Loose"}\nText\n:::\n\nAfter.\n';
    const result = await openDocument({ markdown });
    expect(lockedReasons(result)).toHaveLength(1);
    expect(result).toMatchObject({ ok: true, locked: 1 });
    expect(result.ok && result.content.content?.map((block) => block.type)).toEqual(["heading", "lockedBlock", "paragraph"]);
    // Saved in the tidy spelling (`::` at the top level), the same content.
    expect(await openEditAndSave(markdown)).toEqual({ ok: true, markdown: '## Before\n\n::tabs-item{label="Loose"}\nText\n::\n\nAfter.\n\nAdded.\n' });
  });
});

describe("schema guard", () => {
  // TipTap's list item starts with a paragraph; Markdown can start one with a code block. Rare: it is locked.
  it("locks a list item that starts with a code block", async () => {
    const markdown = "- ```ts\n  x\n  ```\n";
    expect((await checkMarkdown({ markdown, lessonId: LESSON })).markdown).toBe(markdown);
    expect(lockedReasons(await openDocument({ markdown }))).toEqual([expect.stringContaining("Invalid content for node listItem")]);
    expect(await openEditAndSave(markdown)).toEqual({ ok: true, markdown: `${markdown}\nAdded.\n` });
  });
});

describe("same-content guard", () => {
  // Two marks over exactly the same text: Comark keeps the order the author wrote, TipTap's flat marks can't. These
  // are locked (the visual editor would write them the other way round). Link opens outside bold, italic outside strike.
  for (const markdown of ["~~**struck bold**~~\n", "**[bold link](https://example.com)**\n", "~~*a*~~\n"]) {
    it(`locks ${JSON.stringify(markdown)}, which it would rewrite, and saves it unchanged`, async () => {
      const stored = (await checkMarkdown({ markdown, lessonId: LESSON })).markdown;
      expect(stored).toBe(markdown);
      expect(lockedReasons(await openDocument({ markdown: stored }))).toEqual(["the visual editor would change how it is written"]);
      expect(await openEditAndSave(stored)).toEqual({ ok: true, markdown: `${stored}\nAdded.\n` });
    });
  }

  // Spelling the editor would write differently, with the same parsed content: it opens, and the editor shows exactly
  // what the canonical spelling shows (the stored text is kept until the author edits).
  for (const [markdown, canonical] of [
    ["## Hello World\n\n\n\nWrite here.\n\n\n- [ ] First task\n- [ ] Second task\n", "## Hello World\n\nWrite here.\n\n- [ ] First task\n- [ ] Second task\n"],
    ["* one\n* two\n", "- one\n- two\n"],
    ["Hello\n---\n", "## Hello\n"],
    ["__bold__ and _italic_\n", "**bold** and *italic*\n"],
  ] as const) {
    it(`opens ${JSON.stringify(markdown)}, which only spells ${JSON.stringify(canonical)} differently`, async () => {
      const opened = await openDocument({ markdown });
      const reference = await openDocument({ markdown: canonical });
      expect(opened).toMatchObject({ ok: true });
      expect(opened).toEqual(reference);
    });
  }

  it("opens the other nesting of the same marks", async () => {
    for (const markdown of ["**~~struck bold~~**\n", "[**bold link**](https://example.com)\n", "*~~a~~*\n"]) {
      expect(await openDocument({ markdown }), markdown).toMatchObject({ ok: true });
    }
  });
});

describe("saving", () => {
  it("refuses a task item in a numbered list and merged table cells (no Markdown form)", () => {
    const numbered = { type: "doc", content: [{ type: "orderedList", content: [{ type: "listItem", attrs: { checked: false }, content: [{ type: "paragraph" }] }] }] };
    expect(tiptapToComark({ doc: numbered }).problems).toEqual(["a numbered list can't hold task items"]);
    const cell = (colspan: number) => ({ type: "tableCell", attrs: { colspan }, content: [{ type: "paragraph" }] });
    const merged = { type: "doc", content: [{ type: "table", content: [{ type: "tableRow", content: [cell(2)] }] }] };
    expect(tiptapToComark({ doc: merged }).problems).toEqual(["merged table cells have no Markdown form"]);
  });

  it("refuses a task item with two paragraphs (the allowlist refuses its checkbox inside a paragraph)", async () => {
    const item = { type: "listItem", attrs: { checked: false }, content: [{ type: "paragraph", content: [{ type: "text", text: "a" }] }, { type: "paragraph", content: [{ type: "text", text: "b" }] }] };
    const result = await documentToMarkdown({ doc: { type: "doc", content: [{ type: "bulletList", content: [item] }] } });
    expect(result).toEqual({ ok: false, problems: ["a task item can hold only one paragraph"] });
  });

  it("drops empty paragraphs and writes an edited document the server stores unchanged", async () => {
    const doc = {
      type: "doc",
      content: [
        { type: "paragraph" },
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Title" }] },
        { type: "paragraph", content: [{ type: "text", text: "Bold", marks: [{ type: "bold" }] }, { type: "text", text: " text" }] },
        { type: "note", content: [{ type: "paragraph", content: [{ type: "text", text: "A note." }] }] },
      ],
    };
    const result = await documentToMarkdown({ doc });
    expect(result).toEqual({ ok: true, markdown: "## Title\n\n**Bold** text\n\n::note\nA note.\n::\n" });
    const checked = await checkMarkdown({ markdown: result.ok ? result.markdown : "", lessonId: LESSON });
    expect(checked.problems).toEqual([]);
    expect(checked.markdown).toBe(result.ok ? result.markdown : "");
  });
});

describe("saving what the author typed", () => {
  // The editor lets an author type things Markdown has no form for. A save either writes them in a form that reads
  // back as the same document, or refuses with the reason. It never stores text like ":br" (M17 review).
  const text = (value: string, marks?: { type: string }[]) => (marks ? { type: "text", text: value, marks } : { type: "text", text: value });
  const lineBreak = { type: "hardBreak" };
  const bold = [{ type: "bold" }];
  const paragraph = (...content: unknown[]) => ({ type: "paragraph", content });
  const save = (...content: unknown[]) => documentToMarkdown({ doc: { type: "doc", content } as never });

  const SAVED: [string, unknown[], string][] = [
    ["a line break between two lines", [paragraph(text("a"), lineBreak, text("b"))], "a  \nb\n"],
    ["a line break at the end of a paragraph", [paragraph(text("a"), lineBreak)], "a\n"],
    ["a line break at the start of a paragraph", [paragraph(lineBreak, text("b"))], "b\n"],
    ["two line breaks in a row", [paragraph(text("a"), lineBreak, lineBreak, text("b"))], "a  \nb\n"],
    ["a bold line break at the end of bold text", [paragraph(text("a", bold), { ...lineBreak, marks: bold }, text("b"))], "**a**  \nb\n"],
    ["a line break at the end of a heading", [{ type: "heading", attrs: { level: 2 }, content: [text("a"), lineBreak] }], "## a\n"],
    [
      "a line break at the end of a list item",
      [{ type: "bulletList", content: [{ type: "listItem", content: [paragraph(text("a"), lineBreak)] }] }],
      "- a\n",
    ],
    ["spaces at the start and end of a line", [paragraph(text("  a "), lineBreak, text(" b  "))], "a  \nb\n"],
    ["spaces at the edge of bold text", [paragraph(text("a"), text(" b ", bold), text("c"))], "a **b** c\n"],
    ["an empty heading", [{ type: "heading", attrs: { level: 2 } }, paragraph(text("x"))], "x\n"],
    ["a list item with two paragraphs (a loose list)", [{ type: "bulletList", content: [{ type: "listItem", content: [paragraph(text("a")), paragraph(text("b"))] }] }], "- a\n\n  b\n"],
    ["an empty document", [], ""],
  ];
  for (const [name, content, markdown] of SAVED) {
    it(`saves ${name} so it reads back the same, and the server stores it unchanged`, async () => {
      const result = await save(...content);
      expect(result).toEqual({ ok: true, markdown });
      const checked = await checkMarkdown({ markdown, lessonId: LESSON });
      expect(checked.problems).toEqual([]);
      expect(checked.markdown).toBe(markdown);
    });
  }

  it("refuses a line break inside a table cell (GFM cells are one line)", async () => {
    const cell = { type: "tableHeader", content: [paragraph(text("a"), lineBreak, text("b"))] };
    expect(await save({ type: "table", content: [{ type: "tableRow", content: [cell] }] })).toEqual({ ok: false, problems: ["a table cell can't hold a line break"] });
  });

  // The read-back guard: removing it lets these save as text the author didn't write.
  it("refuses bold that Markdown can't write where it sits (it would read back as asterisks)", async () => {
    expect(await save(paragraph(text("-", bold), text("a")))).toEqual({ ok: false, problems: ['saving would change block 1 ("-a")'], block: 1 });
  });

  it("refuses italic inside a word (it would read back as underscores)", async () => {
    expect(await save(paragraph(text("snake"), text("_case", [{ type: "italic" }])))).toEqual({ ok: false, problems: ['saving would change block 1 ("snake_case")'], block: 1 });
  });

  it("names the block by the editor's own count, though the save drops empty paragraphs before it", async () => {
    const result = await documentToMarkdown({ doc: { type: "doc", content: [{ type: "paragraph" }, paragraph(text("-", bold), text("a"))] } as never });
    expect(result).toEqual({ ok: false, problems: ['saving would change block 1 ("-a")'], block: 2 });
  });
});

describe("slash menu", () => {
  it("has one item per insertable catalog block, in catalog order", () => {
    expect(SLASH_ITEMS.map((item) => item.id)).toEqual(DOCUMENT_BLOCKS.filter((block) => block.insert).map((block) => block.id));
  });

  it("covers every block an author adds as a block (not marks, line breaks or list parts)", () => {
    const notInserted = DOCUMENT_BLOCKS.filter((block) => !block.insert).map((block) => block.id);
    expect(notInserted.sort()).toEqual(["bold", "inline-code", "italic", "line-break", "link", "list-item", "strike"]);
  });

  for (const item of SLASH_ITEMS) {
    it(`"${item.id}" inserts a snippet the allowlist keeps unchanged, that fits the schema and round-trips`, async () => {
      if (item.snippet === undefined) {
        expect(item.id).toBe("image"); // Opens the upload instead.
        return;
      }
      const checked = await checkMarkdown({ markdown: item.snippet, lessonId: LESSON });
      expect(checked.problems).toEqual([]);
      expect(checked.markdown).toBe(item.snippet);
      const { content, problems } = await slashItemContent(item);
      expect(problems).toEqual([]);
      documentSchema().nodeFromJSON({ type: "doc", content }).check();
      expect((await roundTrip(item.snippet)).markdown).toBe(item.snippet);
    });
  }
});
