import { EditorState } from "@tiptap/pm/state";
import { describe, expect, it } from "vitest";
import { sourceDetails } from "../../../app/features/documents/editor/image-uploads.ts";
import { documentSchema, documentToMarkdown, finishImageBox, insertImageBoxes } from "../../../app/features/documents/editor/index.ts";

// A picture's box (decision 0061): where it goes, how the picture takes its place, and that a save never holds it.

const SRC = "/files/lesson-images/0190a3b2-1c2d-7e3f-8a4b-5c6d7e8f9a0b/0190a3b2-1c2d-7e3f-8a4b-5c6d7e8f9a0c.png";
const image = `![A chart](${SRC})`;
const paragraph = (text = "") => ({ type: "paragraph", ...(text ? { content: [{ type: "text", text }] } : {}) });
const list = (checked: boolean | null) => ({ type: "bulletList", content: [{ type: "listItem", attrs: { checked }, content: [paragraph("x")] }] });

/** Inserts boxes with the cursor in the text `at` (or the first empty line), then finishes those in `done`. */
function run(options: { content: object[]; at?: string; ids?: string[]; done?: string[] }) {
  const { content, at = "", ids = ["a"], done = ids } = options;
  const { tr } = EditorState.create({ doc: documentSchema().nodeFromJSON({ type: "doc", content }) });
  let pos = -1;
  tr.doc.descendants((node, from) => {
    if (pos === -1 && node.isTextblock && node.textContent === at) pos = from + 1;
  });
  insertImageBoxes({ tr, pos, ids });
  tr.doc.check();
  const boxed = tr.doc.toJSON();
  for (const id of done) finishImageBox({ tr, id, src: SRC, details: { alt: "A chart", title: null } });
  tr.doc.check();
  return { boxed, doc: tr.doc.toJSON() };
}

const saved = async (doc: object) => documentToMarkdown({ doc: doc as never });
const types = (doc: { content: { type: string }[] }) => doc.content.map((block) => block.type);

describe("a picture's box", () => {
  it("takes an empty line's place, and the picture takes the box's", async () => {
    const { boxed, doc } = run({ content: [paragraph("a"), paragraph(), paragraph("b")] });
    expect(types(boxed)).toEqual(["paragraph", "imageUpload", "paragraph"]);
    expect(await saved(boxed)).toEqual({ ok: true, markdown: "a\n\nb\n" });
    expect(await saved(doc)).toEqual({ ok: true, markdown: `a\n\n${image}\n\nb\n` });
  });

  it("goes after the line the cursor is in, never into the middle of it", async () => {
    const { doc } = run({ content: [paragraph("a"), paragraph("b")], at: "a" });
    expect(await saved(doc)).toEqual({ ok: true, markdown: `a\n\n${image}\n\nb\n` });
  });

  it("keeps several pictures in order, and a save leaves out the ones still on their way", async () => {
    const { doc } = run({ content: [paragraph()], ids: ["a", "b", "c"], done: ["c", "a"] });
    expect(types(doc)).toEqual(["paragraph", "imageUpload", "paragraph"]);
    expect(await saved(doc)).toEqual({ ok: true, markdown: `${image}\n\n${image}\n` });
  });

  it.each([
    ["a list item", list(null)],
    ["a task, which holds one line", list(false)],
    ["a table cell", { type: "table", content: [{ type: "tableRow", content: [{ type: "tableHeader", content: [paragraph("x")] }] }] }],
    ["a note", { type: "note", content: [paragraph("x")] }],
    ["a code block", { type: "codeBlock", content: [{ type: "text", text: "x" }] }],
  ])("added from inside %s still saves", async (_name, block) => {
    const { doc } = run({ content: [block], at: "x" });
    const result = await saved(doc);
    expect(result.ok, JSON.stringify(result)).toBe(true);
    expect(result.ok && result.markdown).toContain(image);
  });

  it("saves a found photo with its description and its photographer's credit", async () => {
    const { tr } = EditorState.create({ doc: documentSchema().nodeFromJSON({ type: "doc", content: [{ type: "imageUpload", attrs: { id: "a" } }] }) });
    finishImageBox({ tr, id: "a", src: SRC, details: { alt: "Rocks (at O'Neil's)", title: "Photo by José O'Neil on Pexels" } });
    expect(await saved(tr.doc.toJSON())).toEqual({ ok: true, markdown: `![Rocks (at O'Neil's)](${SRC} "Photo by José O'Neil on Pexels")\n` });
  });

  it.each([
    [null, "Image"],
    ["  ", "Image"],
    ["Describe the image", "Image"],
    ["two\nlines", "two lines"],
    ["x".repeat(301), "x".repeat(300)],
  ])("a save never fails on the description %j", async (alt, expected) => {
    const result = await saved({ type: "doc", content: [{ type: "paragraph", content: [{ type: "image", attrs: { src: SRC, alt } }] }] });
    expect(result).toEqual({ ok: true, markdown: `![${expected}](${SRC})\n` });
  });

  it("does nothing when the box was deleted meanwhile", () => {
    const { doc } = run({ content: [paragraph()], done: ["gone"] });
    expect(JSON.stringify(doc)).not.toContain(SRC);
  });
});

describe("a picture's first description", () => {
  it.each([
    ["sales-chart_2.png", "sales chart 2"],
    ["IMG_2034.JPG", "IMG 2034"],
    ["តារាង [new] *b*.webp", "តារាង new b"],
    ["---.png", "Image"],
  ])("comes from the file %s", (name, alt) => {
    expect(sourceDetails(new File([], name))).toEqual({ alt, title: null });
  });

  it.each([
    ["https://example.com/a/red%20rocks.png?w=2", "red rocks"],
    ["https://example.com/", "Image"],
    ["https://example.com/%E0%A4%A.png", "Image"],
  ])("comes from the link %s", (url, alt) => {
    expect(sourceDetails({ url })).toEqual({ alt, title: null });
  });

  it("is never empty for a found photo", () => {
    expect(sourceDetails({ url: "https://images.pexels.com/1.jpeg", photo: { alt: "", title: "Photo by A on Pexels" } }).alt).toBe("Photo");
  });
});
