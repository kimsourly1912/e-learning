import { describe, expect, it } from "vitest";
import { readLessonLink } from "~/features/authoring/utils/lesson-link";

describe("readLessonLink", () => {
  it("reads what the course outline put in the link", () => {
    expect(readLessonLink({ lessonType: "quiz", courseUpdate: true, position: 3 })).toEqual({ lessonType: "quiz", courseUpdate: true });
  });

  it("says nothing about a page opened another way, or a state it doesn't know", () => {
    expect(readLessonLink(null)).toEqual({});
    expect(readLessonLink({ lessonType: "game", courseUpdate: "yes" })).toEqual({ courseUpdate: false });
  });
});
