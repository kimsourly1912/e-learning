import { describe, expect, it } from "vitest";
import {
  blockFields,
  checkField,
  documentSchema,
  fieldText,
  fieldValue,
  invalidFields,
  locateProblems,
  looksLikeMarkdown,
  markdownPaste,
  nodeTag,
} from "../../../app/features/documents/editor/index.ts";

// The Vue-free pieces behind the visual editor's screens (M17 part B): the props form's fields (from the block
// catalog), where a server problem lands in the document, and what pasted text is read as Markdown.

function doc(...blocks: object[]) {
  return documentSchema().nodeFromJSON({ type: "doc", content: blocks });
}
const paragraph = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });

describe("the props form comes from the block catalog", () => {
  it("lists the labelled props of a component, in catalog order", () => {
    expect(blockFields("videoEmbed").map((field) => [field.key, field.kind, field.required])).toEqual([
      ["provider", "choice", true],
      ["id", "text", true],
      ["title", "text", false],
    ]);
    expect(blockFields("tabsItem").map((field) => field.key)).toEqual(["label"]);
    expect(blockFields("steps")[0]).toMatchObject({ key: "level", kind: "choice", options: ["2", "3", "4"] });
  });

  it("lists the code block's language, file name and highlighted lines, and the image's description", () => {
    expect(blockFields("codeBlock").map((field) => [field.key, field.kind])).toEqual([
      ["language", "choice"],
      ["filename", "text"],
      ["highlights", "lines"],
    ]);
    expect(blockFields("image").map((field) => field.key)).toEqual(["alt", "title", "width"]);
  });

  it("has no fields for a node the author sets nothing on, and none for the parser-written props", () => {
    expect(blockFields("note")).toEqual([]);
    expect(blockFields("paragraph")).toEqual([]);
    expect(blockFields("image").map((field) => field.key)).not.toContain("src");
  });

  it("maps each node to its element tag", () => {
    expect(nodeTag("videoEmbed")).toBe("video-embed");
    expect(nodeTag("codeBlock")).toBe("pre");
    expect(nodeTag("image")).toBe("img");
    expect(nodeTag("paragraph")).toBeUndefined();
  });

  it("checks a value with the catalog's own rule, so the form says what the server would", () => {
    expect(checkField({ node: "tabsItem", key: "label", value: "x".repeat(41) })).toMatch(/40/);
    expect(checkField({ node: "tabsItem", key: "label", value: "Fine" })).toBeNull();
    expect(checkField({ node: "tabsItem", key: "label", value: "" })).toBe("Required");
    expect(checkField({ node: "image", key: "alt", value: "Describe the image" })).toMatch(/Describe/);
    expect(checkField({ node: "image", key: "alt", value: null })).toBe("Required");
    expect(checkField({ node: "videoEmbed", key: "title", value: null })).toBeNull();
    expect(checkField({ node: "codeBlock", key: "language", value: "python" })).toMatch(/list/);
    expect(invalidFields({ node: "videoEmbed", attrs: { provider: "youtube", id: "nope" } }).map((field) => field.key)).toEqual(["id"]);
  });

  it("turns highlighted lines to text and back", () => {
    const field = { kind: "lines" } as const;
    expect(fieldText([1, 3, 5])).toBe("1, 3, 5");
    expect(fieldValue({ field, text: "1, 3  5" })).toEqual([1, 3, 5]);
    expect(fieldValue({ field, text: " " })).toBeNull();
    expect(fieldValue({ field, text: "a" })).toEqual([Number.NaN]);
    expect(checkField({ node: "codeBlock", key: "highlights", value: [Number.NaN] })).not.toBeNull();
    expect(fieldValue({ field: { kind: "text" }, text: "  hi " })).toBe("hi");
  });
});

describe("server problems and save refusals land on their block", () => {
  const video = (id: string) => ({ type: "videoEmbed", attrs: { provider: "youtube", id, title: null } });

  it("puts a problem on the blocks of its tag", () => {
    const document = doc(paragraph("Intro"), video("dQw4w9WgXcQ"), video("dQw4w9WgXcR"));
    const { located, unplaced } = locateProblems({ doc: document, problems: [{ message: "Wrong id", element: "video-embed" }] });
    expect(unplaced).toEqual([]);
    expect(located).toHaveLength(2);
    expect(located[0]?.from).toBe(document.child(0).nodeSize);
  });

  it("narrows to the blocks whose own props fail the catalog's check, when some do", () => {
    const document = doc(video("dQw4w9WgXcQ"), video("not an id"));
    const { located } = locateProblems({ doc: document, problems: [{ message: "Bad id", element: "video-embed" }] });
    expect(located).toHaveLength(1);
    expect(located[0]?.from).toBe(document.child(0).nodeSize);
  });

  it("puts a save refusal on its top-level block by number", () => {
    const document = doc(paragraph("One"), paragraph("Two"), paragraph("Three"));
    const { located } = locateProblems({ doc: document, problems: [{ message: "Saving would change this", block: 3 }] });
    expect(located).toEqual([{ from: document.child(0).nodeSize + document.child(1).nodeSize, to: document.content.size, messages: ["Saving would change this"] }]);
  });

  it("finds an image, a heading, a link and a code block by the server's tag", () => {
    const document = doc(
      { type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: "Head" }] },
      { type: "paragraph", content: [{ type: "text", text: "go", marks: [{ type: "link", attrs: { href: "https://example.com" } }] }] },
      { type: "paragraph", content: [{ type: "image", attrs: { src: "/files/lesson-images/a/b.png", alt: "", title: null } }] },
      { type: "codeBlock", attrs: { language: "ts" }, content: [{ type: "text", text: "x" }] },
    );
    const where = (element: string) => locateProblems({ doc: document, problems: [{ message: "m", element }] }).located.map((block) => block.from);
    expect(where("h3")).toHaveLength(1);
    expect(where("h2")).toHaveLength(0);
    expect(where("a")).toHaveLength(1);
    expect(where("img")).toHaveLength(1);
    expect(where("pre")).toHaveLength(1);
  });

  it("keeps what has no block of its own in the list, and joins messages on one block", () => {
    const document = doc(video("dQw4w9WgXcQ"));
    const result = locateProblems({
      doc: document,
      problems: [
        { message: "No such element", element: "chart" },
        { message: "One", element: "video-embed" },
        { message: "Two", element: "video-embed" },
        { message: "One", element: "video-embed" },
      ],
    });
    expect(result.unplaced).toEqual(["No such element"]);
    expect(result.located[0]?.messages).toEqual(["One", "Two"]);
  });
});

describe("pasted text is read as Markdown only when it looks like it", () => {
  it.each(["## A heading", "- one\n- two", "1. first", "> quoted", "```ts\nx\n```", "::tip\nHi\n::", "| a | b |\n| - | - |", "---", "Some **bold** text", "see [docs](https://example.com)", "use `npm i` now", "~~gone~~"])(
    "reads %j as Markdown",
    (text) => expect(looksLikeMarkdown(text)).toBe(true),
  );

  it.each(["Just a sentence.", "Two\nplain lines", "2 * 3 = 6 and 4 * 5 = 20", "a - b", "issue #12 and a #hash tag", "email me@example.com"])("pastes %j as it is", (text) => {
    expect(looksLikeMarkdown(text)).toBe(false);
  });

  it("converts pasted Markdown with the same parser as a stored lesson", async () => {
    const result = await markdownPaste({ editor: { schema: documentSchema() }, text: "## Title\n\n::tip\nRemember.\n::\n" });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.content.map((block) => block.type)).toEqual(["heading", "tip"]);
  });

  it("refuses Markdown the lesson can't hold, instead of dropping it", async () => {
    const result = await markdownPaste({ editor: { schema: documentSchema() }, text: "::chart\nx\n::\n" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.problems.join(" ")).toMatch(/chart/);
  });
});
