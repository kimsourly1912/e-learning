import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { checkMarkdown } from "#server/features/courses/markdown.rules";
import { checkLessonFile } from "#server/features/lesson-format";
import { parseLessonFile, writeLessonFile } from "#shared/documents/lesson-file";

// Every staging lesson (the visual editor's saved snapshot, refreshed with `pnpm editor:round-trip staging --write`)
// exported as a lesson file, read back and checked as a save: the same body, no problems. So Export .md then Import .md
// never changes a real lesson.

interface Snapshot {
  lessons: { id: string; body: string }[];
}

const SNAPSHOT = JSON.parse(
  readFileSync(resolve(import.meta.dirname, "../../../../test/unit/visual-editor/staging-documents.json"), "utf8"),
) as Snapshot;

describe("staging lessons as lesson files", () => {
  it("has lessons to check", () => {
    expect(SNAPSHOT.lessons.length).toBeGreaterThanOrEqual(12);
  });

  it.each(SNAPSHOT.lessons)("$id: export, parse and check give back the same body", async ({ id, body }) => {
    const text = writeLessonFile({ frontMatter: { title: "Lesson", slug: "lesson", description: "", minutes: 5, version: 3 }, body });
    const parsed = await parseLessonFile({ text });
    expect(parsed.problems).toEqual([]);
    expect(parsed.body).toBe(body);
    const checked = await checkMarkdown({ markdown: parsed.body, lessonId: id });
    expect(checked.problems).toEqual([]);
    expect(checked.markdown).toBe(body);
    // The public check (no lesson, images by shape) passes it too.
    expect((await checkLessonFile({ text })).problems).toEqual([]);
  });
});
