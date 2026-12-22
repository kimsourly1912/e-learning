import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildLessonValues, valuesSql, VALUES_BEGIN, VALUES_END, withValues } from "#server/db/m15-values";
import { wranglerCommand } from "#server/db/wrangler-command";
import type { LessonRow } from "#server/db/m15-values";

const doc = (...content: unknown[]) => JSON.stringify({ type: "doc", content });
const paragraph = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });

function row(overrides: Partial<LessonRow> & Pick<LessonRow, "id">): LessonRow {
  return { course_id: "c1", title: "Intro", type: "video", version: 1, document_body: null, ...overrides };
}

describe("buildLessonValues", () => {
  it("gives slugs unique per course in creation order, and converts documents to the canonical Markdown", async () => {
    const values = await buildLessonValues([
      row({ id: "03", title: "Intro" }),
      row({ id: "01", title: "Intro", type: "document", version: 3, document_body: doc({ type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "It's here" }] }) }),
      row({ id: "02", title: "Intro", course_id: "c2" }),
      row({ id: "04", title: "!!!", type: "document", document_body: doc() }),
    ]);
    expect(values).toEqual([
      { id: "01", version: 3, slug: "intro", markdown: "## It's here\n" },
      { id: "02", version: 1, slug: "intro", markdown: null },
      { id: "03", version: 1, slug: "intro-2", markdown: null },
      { id: "04", version: 1, slug: "lesson", markdown: "" },
    ]);
  });

  it("stops with every problem listed: what the conversion would lose, and what the Markdown rules refuse", async () => {
    const image = { type: "image", attrs: { src: "/files/lesson-images/01/00000000-0000-4000-8000-000000000000.png", alt: "" } };
    const link = { type: "text", text: "x", marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }, { type: "highlight" }] };
    const rows = [row({ id: "01", type: "document", document_body: doc({ type: "paragraph", content: [link, image] }), title: "A" }), row({ id: "02", type: "document", document_body: doc(image, { type: "table" }) })];
    const error: unknown = await buildLessonValues(rows).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message.split("\n")).toEqual([
      "6 problem(s) to fix before the migration:",
      'Lesson 01 ("A"): link "javascript:alert(1)" is not allowed',
      'Lesson 01 ("A"): mark "highlight" has no Markdown form',
      'Lesson 01 ("A"): node "image" inside "paragraph" is skipped',
      'Lesson 02 ("Intro"): node "table" has no Markdown form',
      'Lesson 02 ("Intro"): IMAGE_NOT_ALLOWED img /files/lesson-images/01/00000000-0000-4000-8000-000000000000.png',
      'Lesson 02 ("Intro"): IMAGE_ALT_MISSING img',
    ]);
  });

  it("stops on a body that isn't JSON", async () => {
    await expect(buildLessonValues([row({ id: "01", type: "document", document_body: "{" })])).rejects.toThrow("Lesson 01 (\"Intro\"): document_body is not JSON.");
  });
});

describe("valuesSql and withValues", () => {
  it("writes one escaped INSERT per lesson between the markers, replacing the old block", async () => {
    const values = await buildLessonValues([row({ id: "01", type: "document", document_body: doc(paragraph("It's -- not SQL;")) })]);
    const migration = `before\n${VALUES_BEGIN}\nold\n${VALUES_END}\nafter\n`;
    const once = withValues({ migration, values });
    expect(once).toBe(
      `before\n${VALUES_BEGIN}\nINSERT INTO \`_m15_lesson_values\` (\`id\`, \`version\`, \`slug\`, \`markdown\`) VALUES ('01', 1, 'intro', 'It''s -- not SQL;\n');\n--> statement-breakpoint\n${VALUES_END}\nafter\n`,
    );
    expect(withValues({ migration: once, values })).toBe(once);
    expect(() => withValues({ migration: "no markers", values })).toThrow("no values markers");
  });

  it("refuses a statement D1 can't run or the test helpers would split", () => {
    expect(() => valuesSql([{ id: "01", version: 1, slug: "a", markdown: "x".repeat(100_000) }])).toThrow("over 100000 bytes");
    expect(() => valuesSql([{ id: "01", version: 1, slug: "a", markdown: "--> statement-breakpoint" }])).toThrow("holds");
  });
});

describe("wranglerCommand", () => {
  it("runs wrangler's bin script with Node itself, so no shell or pnpm.cmd is needed on Windows", () => {
    const command = wranglerCommand(["d1", "execute", "DB", "--command", "SELECT id, title FROM lessons"]);
    expect(command.file).toBe(process.execPath);
    expect(existsSync(command.args[0]!)).toBe(true);
    expect(command.args[0]).toMatch(/wrangler[\\/]bin[\\/]wrangler\.js$/);
    expect(command.args.slice(1)).toEqual(["d1", "execute", "DB", "--command", "SELECT id, title FROM lessons"]);
  });
});
