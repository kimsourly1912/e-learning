import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DOCUMENT_BLOCKS } from "#shared/documents/blocks";
import { checkMarkdown } from "#server/features/courses/markdown.rules";
import { openDocument } from "../../../app/features/documents/editor/index.ts";
import { BLOCK_FIXTURES } from "./block-fixtures";
import { roundTrip } from "./round-trip";

// The visual editor must give back, byte for byte, the canonical Markdown the server stores (M17, decision 0051):
// Markdown -> Comark tree -> TipTap JSON (checked by TipTap's schema) -> tree -> Markdown.

const LESSON = "0190a3b2-1c2d-7e3f-8a4b-5c6d7e8f9a0b";
const EVERY_ELEMENT = readFileSync(resolve(import.meta.dirname, "../../../server/features/courses/tests/fixtures/every-element.markdown"), "utf8");

async function canonical(markdown: string) {
  const checked = await checkMarkdown({ markdown, lessonId: LESSON });
  expect(checked.problems).toEqual([]);
  return checked.markdown;
}

async function expectRoundTrip(markdown: string) {
  const stored = await canonical(markdown);
  const result = await roundTrip(stored);
  expect(result.toEditor).toEqual([]);
  expect(result.schema).toBeUndefined();
  expect(result.toMarkdown).toEqual([]);
  expect(result.markdown).toBe(stored);
  // Nothing locked: every block the catalog has opens editable (decision 0052).
  expect(await openDocument({ markdown: stored })).toMatchObject({ ok: true, locked: 0 });
}

describe("visual editor round trip", () => {
  it("has a fixture for every catalog block", () => {
    expect(Object.keys(BLOCK_FIXTURES).sort()).toEqual(DOCUMENT_BLOCKS.map((block) => block.id).sort());
  });

  for (const [id, fixtures] of Object.entries(BLOCK_FIXTURES)) {
    for (const [index, markdown] of fixtures.entries()) {
      it(`${id} #${index + 1} comes back byte for byte`, async () => {
        await expectRoundTrip(markdown);
      });
    }
  }

  it("the fixture with every allowed element comes back byte for byte", async () => {
    await expectRoundTrip(EVERY_ELEMENT);
  });

  it("an empty lesson opens as one empty paragraph and saves as empty", async () => {
    const result = await roundTrip("");
    expect(result.json).toEqual({ type: "doc", content: [{ type: "paragraph" }] });
    expect(result.markdown).toBe("");
  });
});

// Real lessons: the document lessons on staging, pulled read only by `pnpm editor:round-trip staging --write`.
const STAGING = JSON.parse(readFileSync(resolve(import.meta.dirname, "staging-documents.json"), "utf8")) as {
  lessons: { id: string; body: string }[];
};

describe("visual editor round trip on staging's document lessons", () => {
  it("has the snapshot", () => {
    expect(STAGING.lessons.length).toBeGreaterThan(0);
  });

  for (const lesson of STAGING.lessons) {
    it(`lesson ${lesson.id} is stored canonical and comes back byte for byte`, async () => {
      if (lesson.body !== "") expect(await canonical(lesson.body)).toBe(lesson.body);
      const result = await roundTrip(lesson.body);
      expect(result.toEditor).toEqual([]);
      expect(result.schema).toBeUndefined();
      expect(result.markdown).toBe(lesson.body);
    });
  }
});
