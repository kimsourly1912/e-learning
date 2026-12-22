import { describe, expect, it } from "vitest";
import { arrangeSections, boardOrder, stepLesson, stepSection } from "~/features/authoring/utils/outline-board";
import type { BoardSection } from "~/features/authoring/utils/outline-board";

function board(): BoardSection[] {
  return [
    { id: "s1", title: "One", lessons: [{ id: "a", title: "A", type: "video" }, { id: "b", title: "B", type: "quiz" }] },
    { id: "s2", title: "Two", lessons: [] },
    { id: "s3", title: "Three", lessons: [{ id: "c", title: "C", type: "document" }] },
  ];
}

describe("outline board", () => {
  it("moves a lesson inside its section", () => {
    const working = board();
    expect(stepLesson({ board: working, sectionIndex: 0, lessonIndex: 0, offset: 1 })).toEqual({ sectionIndex: 0, lessonIndex: 1 });
    expect(boardOrder(working)).toBe("s1:b,a|s2:|s3:c");
  });

  it("moves a lesson past its section's edge into the next one, empty sections included", () => {
    const working = board();
    expect(stepLesson({ board: working, sectionIndex: 0, lessonIndex: 1, offset: 1 })).toEqual({ sectionIndex: 1, lessonIndex: 0 });
    expect(stepLesson({ board: working, sectionIndex: 1, lessonIndex: 0, offset: 1 })).toEqual({ sectionIndex: 2, lessonIndex: 0 });
    expect(boardOrder(working)).toBe("s1:a|s2:|s3:b,c");
    expect(stepLesson({ board: working, sectionIndex: 2, lessonIndex: 0, offset: -1 })).toEqual({ sectionIndex: 1, lessonIndex: 0 });
    expect(boardOrder(working)).toBe("s1:a|s2:b|s3:c");
  });

  it("stops at the very start and end", () => {
    const working = board();
    expect(stepLesson({ board: working, sectionIndex: 0, lessonIndex: 0, offset: -1 })).toBeNull();
    expect(stepLesson({ board: working, sectionIndex: 2, lessonIndex: 0, offset: 1 })).toBeNull();
    expect(stepSection({ board: working, index: 0, offset: -1 })).toBeNull();
    expect(stepSection({ board: working, index: 2, offset: 1 })).toBeNull();
    expect(boardOrder(working)).toBe(boardOrder(board()));
  });

  it("moves a section with its lessons", () => {
    const working = board();
    expect(stepSection({ board: working, index: 2, offset: -1 })).toBe(1);
    expect(boardOrder(working)).toBe("s1:a,b|s3:c|s2:");
    expect(arrangeSections(working)).toEqual([{ id: "s1", lessonIds: ["a", "b"] }, { id: "s3", lessonIds: ["c"] }, { id: "s2", lessonIds: [] }]);
  });
});
