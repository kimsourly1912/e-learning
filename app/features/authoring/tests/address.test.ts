import { describe, expect, it } from "vitest";
import { courseAddress, lessonAddress } from "~/features/authoring/utils/address";

const COURSE = "11111111-1111-4111-8111-111111111111";
const LESSON = "22222222-2222-4222-8222-222222222222";

describe("courseAddress", () => {
  it("is the course's id, live and openable only once published", () => {
    expect(courseAddress({ courseId: COURSE, published: true })).toEqual({ path: `/courses/${COURSE}`, live: true, canOpen: true });
    expect(courseAddress({ courseId: COURSE, published: false })).toEqual({ path: `/courses/${COURSE}`, live: false, canOpen: false });
  });
});

describe("lessonAddress", () => {
  it("is the public page of a document once the course is published, and it opens", () => {
    expect(lessonAddress({ courseId: COURSE, published: true, lesson: { id: LESSON, type: "document" } })).toEqual({
      path: `/courses/${COURSE}/${LESSON}`,
      live: true,
      canOpen: true,
    });
  });

  it("is the player for a document of a draft course, which is not live and doesn't open", () => {
    expect(lessonAddress({ courseId: COURSE, published: false, lesson: { id: LESSON, type: "document" } })).toEqual({
      path: `/learn/${COURSE}/${LESSON}`,
      live: false,
      canOpen: false,
    });
  });

  it("opens the player for a video or quiz of a draft course, which the author can read", () => {
    for (const type of ["video", "quiz"] as const) {
      expect(lessonAddress({ courseId: COURSE, published: false, lesson: { id: LESSON, type } })).toEqual({
        path: `/learn/${COURSE}/${LESSON}`,
        live: false,
        canOpen: true,
      });
    }
  });

  it("is the public page for a video or quiz of a published course, which opens", () => {
    expect(lessonAddress({ courseId: COURSE, published: true, lesson: { id: LESSON, type: "video" } })).toEqual({
      path: `/courses/${COURSE}/${LESSON}`,
      live: true,
      canOpen: true,
    });
  });
});
