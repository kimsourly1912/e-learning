import { describe, expect, it } from "vitest";
import { DOCUMENT_TREE_FORMAT, documentTreeKey, lessonFileKeys, markdownImageKeys } from "#server/features/courses/document.rules";
import { fileKey, parseFileName, sniffImage, sniffPdf } from "#server/features/courses/files.rules";
import { sameIds, sectionsWithNewLessons } from "#server/features/courses/order.rules";

const LESSON = "0190a000-0000-7000-8000-000000000001";
const IMAGE = `/files/lesson-images/${LESSON}/0190a000-0000-7000-8000-0000000000aa.webp`;

const OTHER = "0190a000-0000-7000-8000-000000000002";

describe("markdownImageKeys", () => {
  it("reads only this lesson's image paths, with the strict pattern", () => {
    const markdown = [
      `![a](${IMAGE})`,
      `![again](${IMAGE} "same file")`,
      `![other](/files/lesson-images/${OTHER}/0190a000-0000-7000-8000-0000000000bb.png)`,
      `![svg](/files/lesson-images/${LESSON}/0190a000-0000-7000-8000-0000000000cc.svg)`,
      `![longer](/files/lesson-images/${LESSON}/0190a000-0000-7000-8000-0000000000dd.png.html)`,
      `![pdf](/files/lesson-pdfs/${LESSON}/0190a000-0000-7000-8000-0000000000ee.pdf)`,
    ].join("\n\n");
    expect(markdownImageKeys({ lessonId: LESSON, markdown })).toEqual([IMAGE.slice("/files/".length)]);
    expect(markdownImageKeys({ lessonId: LESSON, markdown: null })).toEqual([]);
    expect(markdownImageKeys({ lessonId: LESSON, markdown: "" })).toEqual([]);
  });
});

describe("lessonFileKeys", () => {
  it("lists a document's PDF, images and the render tree of its version", () => {
    expect(lessonFileKeys({ id: LESSON, version: 3, pdfKey: "lesson-pdfs/x/y.pdf", documentBody: `![a](${IMAGE})` })).toEqual([
      IMAGE.slice("/files/".length),
      "lesson-pdfs/x/y.pdf",
      `lesson-documents/${LESSON}/3.f${DOCUMENT_TREE_FORMAT}.json`,
    ]);
    expect(documentTreeKey({ lessonId: LESSON, version: 3 })).toBe(`lesson-documents/${LESSON}/3.f${DOCUMENT_TREE_FORMAT}.json`);
  });

  it("lists nothing for a video or quiz lesson", () => {
    expect(lessonFileKeys({ id: LESSON, version: 1, pdfKey: null, documentBody: null })).toEqual([]);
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
    expect(sameIds({ current: ["a", "b"], proposed: ["b", "a"] })).toBe(true);
    expect(sameIds({ current: ["a", "b"], proposed: ["a"] })).toBe(false);
    expect(sameIds({ current: ["a", "b"], proposed: ["a", "a"] })).toBe(false);
    expect(sameIds({ current: ["a", "b"], proposed: ["a", "c"] })).toBe(false);
  });
});

describe("sectionsWithNewLessons", () => {
  it("names the sections whose lessons or lesson order changed", () => {
    const current = [{ id: "s1", lessonIds: ["a", "b"] }, { id: "s2", lessonIds: ["c"] }, { id: "s3", lessonIds: [] }];
    expect(sectionsWithNewLessons({
      current,
      proposed: [{ id: "s2", lessonIds: ["c"] }, { id: "s1", lessonIds: ["a", "b"] }, { id: "s3", lessonIds: [] }],
    })).toEqual([]);
    expect(sectionsWithNewLessons({
      current,
      proposed: [{ id: "s1", lessonIds: ["b", "a"] }, { id: "s2", lessonIds: ["c"] }, { id: "s3", lessonIds: [] }],
    })).toEqual(["s1"]);
    expect(sectionsWithNewLessons({
      current,
      proposed: [{ id: "s1", lessonIds: ["a"] }, { id: "s2", lessonIds: ["c"] }, { id: "s3", lessonIds: ["b"] }],
    })).toEqual(["s1", "s3"]);
  });
});
