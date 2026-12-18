import { describe, expect, it } from "vitest";
import { DOCUMENT_BLOCKS, DOCUMENT_ELEMENTS } from "#shared/documents/blocks";
import { SERVER_RULE_TAGS } from "#server/features/courses/markdown.rules";

// The allowlist reads the block catalog (M17). A block the server has no rule for, or a rule for a tag the catalog
// doesn't have, means one side was changed without the other: both must be decided together.

describe("the block catalog and the server allowlist", () => {
  it("has a server rule for every catalog element and no rule without one", () => {
    expect([...SERVER_RULE_TAGS].sort()).toEqual([...DOCUMENT_ELEMENTS.keys()].sort());
  });

  it("gives each tag to exactly one block", () => {
    const tags = DOCUMENT_BLOCKS.flatMap((block) => block.elements.map((element) => element.tag));
    expect(tags.length).toBe(new Set(tags).size);
  });

  it("has unique block ids, and a block without elements is a variant of a block that has them", () => {
    const ids = DOCUMENT_BLOCKS.map((block) => block.id);
    expect(ids.length).toBe(new Set(ids).size);
    for (const block of DOCUMENT_BLOCKS.filter((each) => each.elements.length === 0)) {
      const base = DOCUMENT_BLOCKS.find((each) => each.id === block.variantOf);
      expect(base?.elements.length, block.id).toBeGreaterThan(0);
    }
  });

  it("names only catalog tags as children and parents", () => {
    for (const element of DOCUMENT_ELEMENTS.values()) {
      for (const tag of [...(element.children ?? []), ...(element.parents ?? [])].filter((each) => each !== "root")) {
        expect(DOCUMENT_ELEMENTS.has(tag), `${element.tag} names ${tag}`).toBe(true);
      }
    }
  });
});
