import { describe, expect, it } from "vitest";
import { isPublicLessonPage, lessonHref, parsePlayerLessonPath, parsePublicLessonPath, playerLessonPath, publicLessonPath } from "#shared/utils/lesson-pages";

const ID = "0190a1b2-0000-7000-8000-000000000000";

describe("lesson addresses", () => {
  it("send a document of a published course to its public page and everything else to the player", () => {
    const lesson = { id: ID, slug: "select-basics" };
    expect(lessonHref({ courseSlug: "sql", coursePublished: true, lesson: { ...lesson, type: "document" } })).toBe("/courses/sql/select-basics");
    expect(lessonHref({ courseSlug: "sql", coursePublished: false, lesson: { ...lesson, type: "document" } })).toBe(`/learn/sql/${ID}`);
    expect(lessonHref({ courseSlug: "sql", coursePublished: true, lesson: { ...lesson, type: "video" } })).toBe(`/learn/sql/${ID}`);
    expect(lessonHref({ courseSlug: "sql", coursePublished: true, lesson: { ...lesson, type: "quiz" } })).toBe(`/learn/sql/${ID}`);
    expect(publicLessonPath({ courseSlug: "sql", lessonSlug: "a" })).toBe("/courses/sql/a");
    expect(playerLessonPath({ courseSlug: "sql", lessonId: ID })).toBe(`/learn/sql/${ID}`);
  });

  it("parse only well-formed public lesson paths", () => {
    expect(parsePublicLessonPath("/courses/sql/select-basics?x=1#top")).toEqual({ courseSlug: "sql", lessonSlug: "select-basics" });
    for (const path of ["/courses/sql", "/courses/sql/", "/courses/SQL/a", "/courses/sql/a/b", "/courses/sql/a%20b", "/courses/sql/-a", "/learn/sql/a"]) {
      expect(parsePublicLessonPath(path), path).toBeNull();
    }
    expect(isPublicLessonPage("/courses/sql/select-basics")).toBe(true);
    expect(isPublicLessonPage("/courses/sql")).toBe(false);
  });

  it("parse only player paths that name a lesson id", () => {
    expect(parsePlayerLessonPath(`/learn/sql/${ID.toUpperCase()}?t=1`)).toEqual({ courseSlug: "sql", lessonId: ID });
    for (const path of ["/learn/sql/exam", "/learn/sql", `/learn/sql/${ID}/x`, `/learn/SQL/${ID}`, `/courses/sql/${ID}`]) {
      expect(parsePlayerLessonPath(path), path).toBeNull();
    }
  });
});
