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

// The visual editor refuses what it can't keep (M17, decision 0051): a lesson stays in the Markdown text box with the
// reason, and nothing is dropped or quietly rewritten.

const LESSON = "0190a3b2-1c2d-7e3f-8a4b-5c6d7e8f9a0b";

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

  it("refuses an element in a place the schema doesn't allow (a tab outside tabs)", async () => {
    const result = await openDocument({ markdown: ':::tabs-item{label="Loose"}\nText\n:::\n' });
    expect(result.ok).toBe(false);
  });
});

describe("schema guard", () => {
  // TipTap's list item starts with a paragraph; Markdown can start one with a code block. Rare: it stays in Markdown.
  it("refuses a list item that starts with a code block", async () => {
    const markdown = "- ```ts\n  x\n  ```\n";
    expect((await checkMarkdown({ markdown, lessonId: LESSON })).markdown).toBe(markdown);
    const result = await openDocument({ markdown });
    expect(result).toEqual({ ok: false, problems: [expect.stringContaining("Invalid content for node listItem")] });
  });
});

describe("byte-for-byte guard", () => {
  // Two marks over exactly the same text: Comark keeps the order the author wrote, TipTap's flat marks can't. These
  // stay in the Markdown text box (reported in the M17 pull request). Link opens outside bold, italic outside strike.
  for (const markdown of ["~~**struck bold**~~\n", "**[bold link](https://example.com)**\n", "~~*a*~~\n"]) {
    it(`refuses to open ${JSON.stringify(markdown)}, which it would rewrite`, async () => {
      const stored = (await checkMarkdown({ markdown, lessonId: LESSON })).markdown;
      expect(stored).toBe(markdown);
      const result = await openDocument({ markdown: stored });
      expect(result).toEqual({ ok: false, problems: [expect.stringContaining("the visual editor would change line 1")] });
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
