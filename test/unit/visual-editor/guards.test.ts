import { EditorState } from "@tiptap/pm/state";
import { describe, expect, it } from "vitest";
import { DOCUMENT_BLOCKS } from "#shared/documents/blocks";
import { checkMarkdown } from "#server/features/courses/markdown.rules";
import {
  SLASH_ITEMS,
  blockFields,
  comarkToTiptap,
  documentSchema,
  documentToMarkdown,
  openDocument,
  selectInserted,
  slashItemContent,
  toolbarGroups,
  tiptapToComark,
} from "../../../app/features/documents/editor/index.ts";
import { roundTrip } from "./round-trip";

// The visual editor keeps what it can't edit (M17, decision 0051; decision 0053): every lesson opens, a block it can't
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
  // A style the editor would give to more or less text (it can't hold a bold space at the end of a link).
  for (const markdown of ["**[bold link ](https://example.com)**\n", "**[a](https://example.com)**[b](https://example.com)\n"]) {
    it(`locks ${JSON.stringify(markdown)}, which it would change, and saves it unchanged`, async () => {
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

  // Styles and a link around exactly the same text: a learner sees the same in any order. TipTap has none, so a save
  // writes one: the link outside bold, bold outside italic, italic outside strike.
  for (const [written, saved] of [
    ["**[a](https://example.com)**", "[**a**](https://example.com)"],
    ["*[a](https://example.com)*", "[*a*](https://example.com)"],
    ["~~[a](https://example.com)~~", "[~~a~~](https://example.com)"],
    ["See **[a](https://example.com)** now", "See [**a**](https://example.com) now"],
    ["**[a](https://example.com)**: text", "[**a**](https://example.com): text"],
    ["~~***[a](https://example.com)***~~", "[***~~a~~***](https://example.com)"],
    ["**[a *b*](https://example.com)**", "[**a *b***](https://example.com)"],
    ["~~**a**~~", "**~~a~~**"],
    ["~~*a*~~", "*~~a~~*"],
  ] as const) {
    it(`opens ${written} in a paragraph, a list and a table, and saves it as ${saved}`, async () => {
      for (const block of [(line: string) => `${line}\n`, (line: string) => `- ${line}\n- x\n`, (line: string) => `| ${line} |\n| - |\n`]) {
        const stored = (await checkMarkdown({ markdown: block(written), lessonId: LESSON })).markdown;
        expect(stored).toContain(written);
        const opened = await openDocument({ markdown: stored });
        expect(opened, stored).toMatchObject({ ok: true, locked: 0 });
        const result = await openEditAndSave(stored);
        if (!result.ok) throw new Error(result.problems.join("; "));
        expect(result.markdown).toContain(saved);
        expect((await checkMarkdown({ markdown: result.markdown, lessonId: LESSON })).markdown).toBe(result.markdown);
        // The same text, address and styles when it is opened again.
        const again = await openDocument({ markdown: result.markdown });
        expect(again).toMatchObject({ ok: true, locked: 0 });
        expect(again.ok && again.content.content?.slice(0, -1)).toEqual(opened.ok && opened.content.content);
      }
    });
  }

  it("still locks a bold link with a setting the editor can't keep", async () => {
    expect(lockedReasons(await openDocument({ markdown: '**[a](https://example.com "Title")**\n' }))).toEqual(['"a" has a "title" setting the visual editor can\'t keep']);
  });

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

  it("writes a line break inside a table cell as <br>, blank lines too (GFM cells are one line)", async () => {
    const cell = { type: "tableHeader", content: [paragraph(text("a"), lineBreak, lineBreak, text("b"))] };
    expect(await save({ type: "table", content: [{ type: "tableRow", content: [cell] }] })).toEqual({ ok: true, markdown: "| a<br><br>b |\n| ---------- |\n" });
  });

  it.each(["~~", "*", "**", "***"])("opens a table with a line break at the edge of %s, or alone in it, and saves it as it was", async (mark) => {
    for (const cell of [`${mark}a<br>${mark}`, `${mark}<br>a${mark}`, `${mark}<br>${mark}`, `x ${mark}a<br>${mark} y`, `x ${mark}<br>a${mark} y`, `${mark}a<br><br>${mark}<br>b`]) {
      const { markdown, problems } = await checkMarkdown({ markdown: `| ${cell} |\n| - |\n`, lessonId: LESSON });
      expect(problems).toEqual([]);
      expect(markdown).toContain(`| ${cell} |`);
      expect(await openDocument({ markdown }), cell).toMatchObject({ ok: true, locked: 0 });
      expect(await openEditAndSave(markdown), cell).toEqual({ ok: true, markdown: `${markdown}\nAdded.\n` });
    }
  });

  it("ends the bold before a line break that a letter follows, where Markdown can't end it after", async () => {
    const boldBreak = { type: "hardBreak", marks: bold };
    const cell = { type: "tableHeader", content: [paragraph(text("a", bold), boldBreak, text("b"))] };
    expect(await save({ type: "table", content: [{ type: "tableRow", content: [cell] }] })).toEqual({ ok: true, markdown: "| **a**<br>b |\n| ---------- |\n" });
  });

  it("ends a mark before a line break where it crosses another mark, which Markdown can't write", async () => {
    const [strike, italic] = [{ type: "strike" }, { type: "italic" }];
    const boldItalic = [...bold, italic];
    const breakIn = (marks: { type: string }[]) => ({ type: "hardBreak", marks });
    const CROSSED = [
      { content: [text("one ", [strike]), breakIn([italic]), text("two", [strike, italic]), text(" three", [strike])], markdown: "~~one~~<br>~~*two* three~~" },
      { content: [text("one ", [italic]), breakIn(boldItalic), text("two three", bold)], markdown: "*one*<br>**two three**" },
      { content: [breakIn([italic]), text("two", boldItalic), text(" three", bold)], markdown: "<br>***two* three**" },
    ];
    for (const { content, markdown } of CROSSED) {
      const cell = { type: "tableHeader", content: [paragraph(...content)] };
      const result = await save({ type: "table", content: [{ type: "tableRow", content: [cell] }] });
      expect(result, markdown).toMatchObject({ ok: true });
      expect(result.ok && result.markdown.split("\n")[0]).toBe(`| ${markdown} |`);
    }
  });

  /** Opens the Markdown as the server stores it, and saves it with an edit under it. `beside`: with an edit that needs tidying. */
  async function openStored(source: string) {
    const { markdown, problems } = await checkMarkdown({ markdown: source, lessonId: LESSON });
    expect(problems).toEqual([]);
    const opened = await openDocument({ markdown });
    expect(opened, source).toMatchObject({ ok: true, locked: 0 });
    if (!opened.ok) throw new Error("didn't open");
    const trimmed = await documentToMarkdown({ doc: { ...opened.content, content: [...opened.content.content!, paragraph(text("Added. "))] } as never });
    return { markdown, edited: await openEditAndSave(markdown), beside: trimmed };
  }

  it("opens a table with two line breaks in a row that carry different marks, and saves it as it was", async () => {
    for (const cell of ["*<br>*~~<br>~~", "a *<br>*~~<br>~~ b", "~~a<br>~~*<br>b*", "**<br>**~~<br>~~*<br>*"]) {
      const { markdown, edited, beside } = await openStored(`| ${cell} |\n| - |\n`);
      expect(markdown).toContain(`| ${cell} |`);
      expect(edited, cell).toEqual({ ok: true, markdown: `${markdown}\nAdded.\n` });
      expect(beside, cell).toMatchObject({ ok: true });
    }
  });

  it("opens a link whose text starts or ends with a space, in a table and in a paragraph, and keeps it", async () => {
    const link = (words: string) => `[${words}](https://example.com)`;
    for (const words of [link("a "), link(" a"), link(" a "), `x${link("a ")}`, `${link(" a")}y`, `x${link(" a ")}y`, link("**a** "), link(" **a**"), `x ${link(" **a** b ")}`]) {
      for (const source of [`| ${words} |\n| - |\n`, `${words}\n`]) {
        const { markdown, edited, beside } = await openStored(source);
        expect(markdown).toContain(words);
        expect(edited, source).toEqual({ ok: true, markdown: `${markdown}\nAdded.\n` });
        // Trimmed at most at the edge of the line, never between two words.
        expect(beside.ok && beside.markdown, source).toContain("](https://example.com)");
        if (words === `x${link(" a ")}y`) expect(beside.ok && beside.markdown).toContain(words);
      }
    }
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
  const text = (value: string) => ({ type: "text", text: value });
  const paragraph = (...content: object[]) => ({ type: "paragraph", content });

  it("has one item per insertable catalog block, in catalog order", () => {
    expect(SLASH_ITEMS.map((item) => item.id)).toEqual(DOCUMENT_BLOCKS.filter((block) => block.insert).map((block) => block.id));
  });

  it("is in the toolbar too: every item once, under its group", () => {
    const groups = toolbarGroups(SLASH_ITEMS);
    expect(groups.map((group) => group.label)).toEqual(["Text", "List", "Media", "Code", "Callout", "Layout"]);
    expect(groups.flatMap((group) => group.items.map((item) => item.id)).sort()).toEqual(SLASH_ITEMS.map((item) => item.id).sort());
  });

  it("has three starter diagrams, in the Media group; every other block goes in blank", () => {
    const starters = SLASH_ITEMS.filter((item) => item.starter);
    expect(starters.map((item) => [item.id, item.group])).toEqual([["flowchart", "media"], ["sequence-diagram", "media"], ["erd", "media"]]);
    for (const item of starters) expect(DOCUMENT_BLOCKS.find((block) => block.id === item.id)).toMatchObject({ variantOf: "code-block", elements: [], added: "2026-12-22" });
  });

  it("covers every block an author adds as a block (not marks, line breaks or list parts)", () => {
    const notInserted = DOCUMENT_BLOCKS.filter((block) => !block.insert).map((block) => block.id);
    expect(notInserted.sort()).toEqual(["bold", "inline-code", "italic", "line-break", "link", "list-item", "strike"]);
  });

  it("starts a list with one item, and a save drops only the task items left empty", async () => {
    const { content } = await slashItemContent(SLASH_ITEMS.find((item) => item.id === "task-list")!);
    const [list] = content;
    expect(list?.content).toHaveLength(1);
    const [empty] = list!.content!;
    const doc = { type: "doc", content: [{ ...list, content: [{ ...empty, content: [paragraph(text("Read"))] }, empty] }] };
    expect(await documentToMarkdown({ doc: doc as never })).toEqual({ ok: true, markdown: "- [ ] Read\n" });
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
      expect((await roundTrip(item.snippet)).markdown).toBe(item.snippet);
    });

    if (item.starter) {
      it(`"${item.id}" goes in with its words, opens with nothing locked and saves as it is`, async () => {
        const { content, problems } = await slashItemContent(item);
        expect(problems).toEqual([]);
        expect(content).toHaveLength(1);
        expect(await documentToMarkdown({ doc: { type: "doc", content } })).toEqual({ ok: true, markdown: item.snippet });
        expect(await openDocument({ markdown: item.snippet! })).toMatchObject({ ok: true, locked: 0, content: { content } });
      });
      continue;
    }

    it(`"${item.id}" goes in blank, takes the cursor and never blocks the editor's own save check`, async () => {
      if (item.snippet === undefined) return;
      const { content, problems } = await slashItemContent(item);
      expect(problems).toEqual([]);
      const schema = documentSchema();
      const doc = schema.nodeFromJSON({ type: "doc", content });
      doc.check();
      expect(doc.textContent).toBe("");
      doc.descendants((node) => {
        for (const field of blockFields(node.type.name)) if (field.kind !== "choice") expect(node.attrs[field.key], field.key).toBeNull();
      });

      // Into the empty line between two paragraphs, as the slash menu does.
      const before = schema.nodeFromJSON({ type: "doc", content: [paragraph(text("a")), { type: "paragraph" }, paragraph(text("b"))] });
      const tr = EditorState.create({ doc: before }).tr;
      tr.replaceWith(3, 5, doc.content);
      selectInserted(tr);
      if (!["divider", "video"].includes(item.id)) {
        expect(tr.selection.$from.parent.content.size).toBe(0);
        expect(tr.selection.from).toBeGreaterThan(3);
        expect(tr.selection.from).toBeLessThan(3 + doc.content.size);
      }

      const saved = await documentToMarkdown({ doc: tr.doc.toJSON() });
      expect(saved.ok, JSON.stringify(saved)).toBe(true);
      const checked = await checkMarkdown({ markdown: saved.ok ? saved.markdown : "", lessonId: LESSON });
      // Only a required field left empty is refused, by the server, on its block.
      const required = { tabs: "ATTRIBUTE_MISSING", video: "ATTRIBUTE_MISSING" }[item.id];
      expect([...new Set(checked.problems.map((problem) => problem.code))]).toEqual(required ? [required] : []);
    });
  }
});
