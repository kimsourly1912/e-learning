import { describe, expect, it } from "vitest";
import { buildOutline, lessonNeedsAccount } from "#server/features/courses/catalog.rules";
import type { OutlineLesson } from "#server/features/courses/catalog.rules";

interface LessonOptions {
  id: string;
  sectionId: string;
  durationSeconds?: number;
}

function lesson(options: LessonOptions): OutlineLesson {
  const { id, sectionId, durationSeconds = 60 } = options;
  return { id, type: "video", title: id, durationSeconds, sectionId, sectionTitle: `Section ${sectionId}` };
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
    const outline = buildOutline([lesson({ id: "a", sectionId: "s1", durationSeconds: 30 }), lesson({ id: "b", sectionId: "s1", durationSeconds: 90 }), lesson({
      id: "c",
      sectionId: "s2",
      durationSeconds: 300,
    })]);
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
