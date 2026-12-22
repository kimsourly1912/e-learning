import { createHighlighterCore } from "shiki/core";
import type * as Shiki from "shiki/core";
import { describe, expect, it, vi } from "vitest";
import { highlightCode } from "../../../app/features/documents/editor/code-highlighter.ts";

// The browser's highlighter is loaded on demand (M24). A load that fails must not stick.

vi.mock("shiki/core", async (importOriginal) => {
  const actual = await importOriginal<typeof Shiki>();
  return { ...actual, createHighlighterCore: vi.fn(actual.createHighlighterCore) };
});

describe("the highlighter", () => {
  it("is made again after a failure, so the next block gets its colours", async () => {
    vi.mocked(createHighlighterCore).mockRejectedValueOnce(new Error("chunk load failed"));
    await expect(highlightCode({ code: "const a = 1;", grammar: "typescript" })).rejects.toThrow("chunk load failed");
    expect((await highlightCode({ code: "const a = 1;", grammar: "typescript" })).length).toBeGreaterThan(1);
  });
});
