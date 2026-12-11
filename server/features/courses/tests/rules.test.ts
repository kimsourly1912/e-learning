import { describe, expect, it } from "vitest";
import { documentImageKeys, sanitizeDocument, safeLinkHref } from "#server/features/courses/document.rules";
import { fileKey, parseFileName, sniffImage, sniffPdf } from "#server/features/courses/files.rules";
import { sameIds } from "#server/features/courses/order.rules";

const LESSON = "0190a000-0000-7000-8000-000000000001";
const IMAGE = `/files/lesson-images/${LESSON}/0190a000-0000-7000-8000-0000000000aa.webp`;

function sanitize(content: unknown[]) {
  return sanitizeDocument({ input: { type: "doc", content }, lessonId: LESSON });
}

describe("sanitizeDocument", () => {
  it("keeps the allowed nodes, marks and attributes", () => {
    const content = [
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Title" }] },
      { type: "paragraph", content: [
        { type: "text", text: "Bold", marks: [{ type: "bold" }, { type: "italic" }] },
        { type: "hardBreak" },
        { type: "text", text: "link", marks: [{ type: "link", attrs: { href: "https://example.com/a", target: "_blank", onclick: "x" } }] },
      ] },
      { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "one" }] }] }] },
      { type: "orderedList", attrs: { start: 3 }, content: [{ type: "listItem", content: [{ type: "paragraph" }] }] },
      { type: "codeBlock", attrs: { language: "sql" }, content: [{ type: "text", text: "select 1", marks: [{ type: "bold" }] }] },
      { type: "blockquote", content: [{ type: "paragraph", content: [{ type: "text", text: "q" }] }] },
      { type: "horizontalRule" },
      { type: "image", attrs: { src: IMAGE, alt: "A", title: "T", onerror: "x" } },
    ];
    expect(sanitize(content).content).toEqual([
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Title" }] },
      { type: "paragraph", content: [
        { type: "text", text: "Bold", marks: [{ type: "bold" }, { type: "italic" }] },
        { type: "hardBreak" },
        { type: "text", text: "link", marks: [{ type: "link", attrs: { href: "https://example.com/a" } }] },
      ] },
      { type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "one" }] }] }] },
      { type: "orderedList", attrs: { start: 3 }, content: [{ type: "listItem", content: [{ type: "paragraph" }] }] },
      { type: "codeBlock", attrs: { language: "sql" }, content: [{ type: "text", text: "select 1" }] },
      { type: "blockquote", content: [{ type: "paragraph", content: [{ type: "text", text: "q" }] }] },
      { type: "horizontalRule" },
      { type: "image", attrs: { src: IMAGE, alt: "A", title: "T" } },
    ]);
  });

  it("drops script, html and unknown nodes with everything inside them", () => {
    const result = sanitize([
      { type: "script", content: [{ type: "text", text: "alert(1)" }] },
      { type: "html", attrs: { html: "<script>alert(1)</script>" } },
      { type: "iframe", attrs: { src: "https://evil.example" } },
      { type: "paragraph", content: [{ type: "mention", attrs: { id: "x" } }, { type: "text", text: "ok" }] },
      { type: "__proto__" },
      { type: "constructor" },
    ]);
    expect(result.content).toEqual([{ type: "paragraph", content: [{ type: "text", text: "ok" }] }]);
    expect(JSON.stringify(result)).not.toMatch(/alert|iframe|mention/);
  });

  it("keeps text that looks like HTML as plain text (escaped when rendered)", () => {
    const result = sanitize([{ type: "paragraph", content: [{ type: "text", text: "<script>alert(1)</script>" }] }]);
    expect(result.content).toEqual([{ type: "paragraph", content: [{ type: "text", text: "<script>alert(1)</script>" }] }]);
  });

  it("drops unsafe links and foreign images", () => {
    const result = sanitize([
      { type: "paragraph", content: [{ type: "text", text: "a", marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }] }] },
      { type: "paragraph", content: [{ type: "text", text: "b", marks: [{ type: "link", attrs: { href: "data:text/html,x" } }] }] },
      { type: "image", attrs: { src: "https://evil.example/x.png" } },
      { type: "image", attrs: { src: `${IMAGE}?x=1` } },
      { type: "image", attrs: { src: `/files/lesson-images/${LESSON}/../covers/x.png` } },
    ]);
    expect(result.content).toEqual([
      { type: "paragraph", content: [{ type: "text", text: "a" }] },
      { type: "paragraph", content: [{ type: "text", text: "b" }] },
    ]);
  });

  it("fixes structure: wrong children dropped, empty lists dropped, empty docs get a paragraph", () => {
    expect(sanitize([{ type: "bulletList", content: [{ type: "paragraph" }] }]).content).toEqual([{ type: "paragraph" }]);
    expect(sanitize([{ type: "paragraph", content: [{ type: "paragraph" }, { type: "text", text: "" }] }]).content).toEqual([{ type: "paragraph" }]);
    expect(sanitize([{ type: "heading", attrs: { level: 9 } }]).content).toEqual([{ type: "heading", attrs: { level: 2 } }]);
    expect(sanitizeDocument({ input: "nope", lessonId: LESSON })).toEqual({ type: "doc", content: [{ type: "paragraph" }] });
  });

  it("refuses documents past the limits", () => {
    let deep: Record<string, unknown> = { type: "paragraph" };
    for (let index = 0; index < 40; index += 1) deep = { type: "blockquote", content: [deep] };
    expect(() => sanitize([deep])).toThrow(expect.objectContaining({ code: "DOCUMENT_TOO_LARGE" }));
    const long = Array.from({ length: 30_000 }, () => ({ type: "horizontalRule" }));
    expect(() => sanitize(long)).toThrow(expect.objectContaining({ code: "DOCUMENT_TOO_LARGE" }));
  });

  it("lists the image keys a document shows", () => {
    expect(documentImageKeys(sanitize([{ type: "image", attrs: { src: IMAGE } }]))).toEqual([IMAGE.slice("/files/".length)]);
  });

  it("safeLinkHref allows http, https and mailto only", () => {
    expect(safeLinkHref("https://a.example/x")).toBe("https://a.example/x");
    expect(safeLinkHref("mailto:a@example.com")).toBe("mailto:a@example.com");
    expect(safeLinkHref(" JavaScript:alert(1)")).toBeNull();
    expect(safeLinkHref("/relative")).toBeNull();
  });
});

describe("files", () => {
  it("knows a file by its first bytes", () => {
    expect(sniffImage(new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))?.extension).toBe("png");
    expect(sniffImage(new Uint8Array([0xFF, 0xD8, 0xFF, 0xE0]))?.extension).toBe("jpg");
    expect(sniffImage(new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 "))?.extension).toBe("webp");
    expect(sniffImage(new TextEncoder().encode("<svg xmlns=\"http://www.w3.org/2000/svg\">"))).toBeNull();
    expect(sniffImage(new TextEncoder().encode("GIF89a"))).toBeNull();
    expect(sniffPdf(new TextEncoder().encode("%PDF-1.4"))?.contentType).toBe("application/pdf");
    expect(sniffPdf(new TextEncoder().encode("<html>"))).toBeNull();
  });

  it("parses only well-formed file names", () => {
    const id = "0190a000-0000-7000-8000-0000000000aa";
    expect(parseFileName(`${id}.png`)?.kind.contentType).toBe("image/png");
    for (const name of [`${id}.svg`, `${id}.png.html`, `../${id}.png`, `${id}`, "x.png", `${id.toUpperCase()}.png`]) {
      expect(parseFileName(name)).toBeNull();
    }
    expect(fileKey({ folder: "lessonPdf", ownerId: "o", fileId: id, kind: { extension: "pdf", contentType: "application/pdf" } })).toBe(`lesson-pdfs/o/${id}.pdf`);
  });
});

describe("sameIds", () => {
  it("is true only for the same ids, each once", () => {
    expect(sameIds(["a", "b"], ["b", "a"])).toBe(true);
    expect(sameIds(["a", "b"], ["a"])).toBe(false);
    expect(sameIds(["a", "b"], ["a", "a"])).toBe(false);
    expect(sameIds(["a", "b"], ["a", "c"])).toBe(false);
  });
});
