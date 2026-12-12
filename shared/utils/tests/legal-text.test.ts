import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LEGAL_TEXT_MARKER, parseLegalText } from "#shared/utils/legal-text";

const LEGAL_DIR = join(import.meta.dirname, "../../../docs/legal");

function file(below: string) {
  return `Notes for the owner: [OWNER: not shown]\n\n${LEGAL_TEXT_MARKER}\n${below}`;
}

describe("legal text", () => {
  it("shows headings, lists and paragraphs from below the marker only", () => {
    const text = parseLegalText(
      file("# Privacy policy\n\nWe keep backups 30 days.\nThey are encrypted.\n\n## What we collect\n\n- Email\n- Nickname\n"),
    );
    expect(text).toEqual({
      published: true,
      blocks: [
        { type: "heading", level: 1, text: "Privacy policy" },
        { type: "paragraph", text: "We keep backups 30 days. They are encrypted." },
        { type: "heading", level: 2, text: "What we collect" },
        { type: "list", items: ["Email", "Nickname"] },
      ],
    });
    expect(JSON.stringify(text)).not.toContain("Notes for the owner");
  });

  it("keeps a heading and the paragraph right under it apart", () => {
    expect(parseLegalText(file("## Contact\nWrite to us.")).blocks).toEqual([
      { type: "heading", level: 2, text: "Contact" },
      { type: "paragraph", text: "Write to us." },
    ]);
  });

  it("is not published while the owner's placeholder is left, the text is empty, or the marker is missing", () => {
    expect(parseLegalText(file("[OWNER: write the policy here]"))).toEqual({ published: false, blocks: [] });
    expect(parseLegalText(file("A real paragraph.\n\n[OWNER: still to write]")).published).toBe(false);
    expect(parseLegalText(file("  \n")).published).toBe(false);
    expect(parseLegalText("# Text with no marker\n\nParagraph.").published).toBe(false);
  });

  it("never turns text into markup: it stays plain strings", () => {
    const [block] = parseLegalText(file("<script>alert(1)</script>")).blocks;
    expect(block).toEqual({ type: "paragraph", text: "<script>alert(1)</script>" });
  });
});

describe("the owner's files in docs/legal", () => {
  it("have the marker line, so the page can tell what to show", () => {
    for (const name of ["privacy-policy.md", "terms.md"]) {
      expect(readFileSync(join(LEGAL_DIR, name), "utf8"), name).toContain(LEGAL_TEXT_MARKER);
    }
  });

  it("say, once the privacy policy is written, that backups are kept 30 days (plan M14)", () => {
    const policy = parseLegalText(readFileSync(join(LEGAL_DIR, "privacy-policy.md"), "utf8"));
    if (!policy.published) return; // still the owner's placeholder
    const words = policy.blocks.map((block) => (block.type === "list" ? block.items.join(" ") : block.text)).join(" ");
    expect(words).toMatch(/30 days/);
  });
});
