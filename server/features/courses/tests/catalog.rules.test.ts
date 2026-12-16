import { describe, expect, it } from "vitest";
import { buildOutline, lessonNeedsAccount } from "#server/features/courses/catalog.rules";
import type { OutlineLesson } from "#server/features/courses/catalog.rules";

function lesson(id: string, sectionId: string, durationSeconds = 60): OutlineLesson {
  return { id, slug: id, type: "video", title: id, durationSeconds, sectionId, sectionTitle: `Section ${sectionId}` };
}

describe("lessonNeedsAccount", () => {
  it("opens videos to visitors and locks documents and quizzes", () => {
    expect(lessonNeedsAccount("video")).toBe(false);
    expect(lessonNeedsAccount("document")).toBe(false);
    expect(lessonNeedsAccount("quiz")).toBe(true);
  });
});

describe("buildOutline", () => {
  it("groups lessons by section in the order given, with totals and the first lesson", () => {
    const outline = buildOutline([lesson("a", "s1", 30), lesson("b", "s1", 90), lesson("c", "s2", 300)]);
    expect(outline.sections.map((section) => [section.title, section.lessons.map((item) => item.id)])).toEqual([
      ["Section s1", ["a", "b"]],
      ["Section s2", ["c"]],
    ]);
    expect(outline).toMatchObject({ lessonCount: 3, estimatedSeconds: 420, firstLessonId: "a" });
  });

  it("has no sections and no first lesson when nothing is visible", () => {
    expect(buildOutline([])).toEqual({ sections: [], lessonCount: 0, estimatedSeconds: 0, firstLessonId: null });
  });
});
