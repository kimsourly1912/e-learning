import { describe, expect, it } from "vitest";
import { checkMarkdown } from "#server/features/courses/markdown.rules";
import { documentJsonProblems, documentJsonToMarkdown } from "#server/features/courses/tiptap-markdown.rules";

const LESSON = "0190a3b2-1c2d-7e3f-8a4b-5c6d7e8f9a0b";
const IMAGE = `/files/lesson-images/${LESSON}/0190a3b2-1c2d-7e3f-8a4b-5c6d7e8f9a0c.png`;

const text = (value: string, marks?: { type: string; attrs?: Record<string, unknown> }[]) => (marks ? { type: "text", text: value, marks } : { type: "text", text: value });
const p = (...content: unknown[]) => ({ type: "paragraph", content });
const doc = (...content: unknown[]) => ({ type: "doc", content });

async function convert(document: unknown) {
  return documentJsonToMarkdown(document);
}

describe("documentJsonToMarkdown", () => {
  it.each([
    ["heading 1 (the check later turns it into ##)", doc({ type: "heading", attrs: { level: 1 }, content: [text("One")] }), "# One\n"],
    ["heading 2 to 4", doc({ type: "heading", attrs: { level: 2 }, content: [text("Two")] }, { type: "heading", attrs: { level: 4 }, content: [text("Four")] }), "## Two\n\n#### Four\n"],
    ["paragraph", doc(p(text("Hello"))), "Hello\n"],
    ["bullet list", doc({ type: "bulletList", content: [{ type: "listItem", content: [p(text("a"))] }, { type: "listItem", content: [p(text("b"))] }] }), "- a\n- b\n"],
    ["ordered list from 3", doc({ type: "orderedList", attrs: { start: 3 }, content: [{ type: "listItem", content: [p(text("c"))] }] }), "3. c\n"],
    ["blockquote", doc({ type: "blockquote", content: [p(text("q"))] }), "> q\n"],
    ["code block", doc({ type: "codeBlock", attrs: { language: "js" }, content: [text("let a = 1;")] }), "```js\nlet a = 1;\n```\n"],
    ["code block without language", doc({ type: "codeBlock", attrs: { language: null }, content: [text("x")] }), "```\nx\n```\n"],
    ["divider", doc(p(text("a")), { type: "horizontalRule" }, p(text("b"))), "a\n\n---\n\nb\n"],
    ["image", doc({ type: "image", attrs: { src: IMAGE, alt: "A chart", title: null } }), `![A chart](${IMAGE})\n`],
    ["hard break", doc(p(text("a"), { type: "hardBreak" }, text("b"))), "a  \nb\n"],
    ["bold", doc(p(text("b", [{ type: "bold" }]))), "**b**\n"],
    ["italic", doc(p(text("i", [{ type: "italic" }]))), "*i*\n"],
    ["strike", doc(p(text("s", [{ type: "strike" }]))), "~~s~~\n"],
    ["inline code", doc(p(text("c", [{ type: "code" }]))), "`c`\n"],
    ["link", doc(p(text("site", [{ type: "link", attrs: { href: "https://example.com/" } }]))), "[site](https://example.com/)\n"],
    ["underline is dropped, its text kept", doc(p(text("u", [{ type: "underline" }]))), "u\n"],
    ["a bold link", doc(p(text("go", [{ type: "link", attrs: { href: "https://x.example/" } }, { type: "bold" }]))), "[**go**](https://x.example/)\n"],
    ["neighbouring bold text stays one run", doc(p(text("a", [{ type: "bold" }]), text("b", [{ type: "bold" }, { type: "italic" }]))), "**a*b***\n"],
    ["spaces at the edge of a mark move outside it", doc(p(text("x"), text(" italic ", [{ type: "italic" }]), text("y"))), "x *italic* y\n"],
    ["empty document", doc(p()), ""],
    ["not a document", { type: "other" }, ""],
  ])("%s", async (_name, input, expected) => {
    expect(await convert(input)).toBe(expected);
    // Everything the old allowlist saved converts without a loss to report.
    expect(documentJsonProblems(input)).toEqual(input.type === "doc" ? [] : ["the body is not an editor document"]);
  });

  it("keeps every character of text full of Markdown syntax, through the save check", async () => {
    const tricky = "1. not a list * star _under_ # hash <b>tag</b> ::note | pipe [link](x) `tick` \\ back";
    const markdown = await convert(doc(p(text(tricky)), { type: "codeBlock", attrs: { language: "md" }, content: [text("```\nfence inside\n```")] }));
    const checked = await checkMarkdown({ markdown, lessonId: LESSON });
    expect(checked.problems).toEqual([]);
    expect(checked.nodes[0]).toEqual(["p", {}, tricky]);
    expect(checked.nodes[1]).toEqual(["pre", { language: "md" }, ["code", { class: "language-md" }, "```\nfence inside\n```"]]);
  });

  it("converts nested lists and a list item with two paragraphs", async () => {
    const input = doc({ type: "bulletList", content: [
      { type: "listItem", content: [p(text("one")), { type: "bulletList", content: [{ type: "listItem", content: [p(text("inner"))] }] }] },
      { type: "listItem", content: [p(text("two")), p(text("more"))] },
    ] });
    const checked = await checkMarkdown({ markdown: await convert(input), lessonId: LESSON });
    expect(checked.problems).toEqual([]);
    expect(checked.nodes).toEqual([["ul", {}, ["li", {}, ["p", {}, "one"], ["ul", {}, ["li", {}, "inner"]]], ["li", {}, ["p", {}, "two"], ["p", {}, "more"]]]]);
  });

  it("leaves what the new allowlist refuses for the check to report (alt text, code language)", async () => {
    const markdown = await convert(doc({ type: "image", attrs: { src: IMAGE, alt: null } }, { type: "codeBlock", attrs: { language: "python" }, content: [text("print(1)")] }));
    const { problems } = await checkMarkdown({ markdown, lessonId: LESSON });
    expect(problems.map((problem) => problem.code).sort()).toEqual(["CODE_LANGUAGE_NOT_ALLOWED", "IMAGE_ALT_MISSING"]);
  });
});
