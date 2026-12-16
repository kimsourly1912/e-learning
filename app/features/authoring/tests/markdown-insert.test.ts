import { describe, expect, it } from "vitest";
import { insertSnippet } from "~/features/authoring/markdown-insert";

const NOTE = "::note\nText\n::\n";

describe("insertSnippet", () => {
  it("puts a block into empty text as it is", () => {
    expect(insertSnippet({ text: "", start: 0, end: 0, snippet: NOTE })).toEqual({ text: NOTE, selectionStart: NOTE.length, selectionEnd: NOTE.length });
  });

  it("starts a new paragraph when the cursor is at the end of a line of text", () => {
    const result = insertSnippet({ text: "Intro", start: 5, end: 5, snippet: NOTE });
    expect(result.text).toBe(`Intro\n\n${NOTE}`);
    expect(result.selectionStart).toBe(result.text.length);
  });

  it("adds only one newline after a line end, and none after a blank line", () => {
    expect(insertSnippet({ text: "Intro\n", start: 6, end: 6, snippet: NOTE }).text).toBe(`Intro\n\n${NOTE}`);
    expect(insertSnippet({ text: "Intro\n\n", start: 7, end: 7, snippet: NOTE }).text).toBe(`Intro\n\n${NOTE}`);
  });

  it("splits text at the cursor into separate blocks", () => {
    const result = insertSnippet({ text: "Before after", start: 6, end: 6, snippet: NOTE });
    expect(result.text).toBe(`Before\n\n${NOTE}\nafter`);
  });

  it("keeps a blank line before the text that follows", () => {
    const result = insertSnippet({ text: "Intro\n\nNext", start: 7, end: 7, snippet: NOTE });
    expect(result.text).toBe(`Intro\n\n${NOTE}\nNext`);
  });

  it("replaces a selection", () => {
    expect(insertSnippet({ text: "Remove me", start: 0, end: 9, snippet: NOTE }).text).toBe(NOTE);
  });

  it("selects the placeholder to type over", () => {
    const snippet = "![Describe the image](/files/lesson-images/a/b.webp)\n";
    const result = insertSnippet({ text: "Intro", start: 5, end: 5, snippet, select: "Describe the image" });
    expect(result.text.slice(result.selectionStart, result.selectionEnd)).toBe("Describe the image");
  });
});
