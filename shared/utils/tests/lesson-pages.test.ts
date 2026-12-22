import { describe, expect, it } from "vitest";
import {
  courseHref,
  examPath,
  isLessonEditorPage,
  isPublicLessonPage,
  lessonHref,
  parseCoursePath,
  parseExamPath,
  parseLessonEditorPath,
  parsePlayerLessonPath,
  parsePublicLessonPath,
  playerLessonPath,
  publicLessonPath,
} from "#shared/utils/lesson-pages";

const COURSE = "0190a1b2-0000-7000-8000-00000000000c";
const LESSON = "0190a1b2-0000-7000-8000-000000000001";

describe("lesson addresses (decision 0054)", () => {
  it("send a document of a published course to its public page and everything else to the player", () => {
    const lesson = { id: LESSON };
    expect(lessonHref({ courseId: COURSE, coursePublished: true, lesson: { ...lesson, type: "document" } })).toBe(`/courses/${COURSE}/${LESSON}`);
    expect(lessonHref({ courseId: COURSE, coursePublished: false, lesson: { ...lesson, type: "document" } })).toBe(`/learn/${COURSE}/${LESSON}`);
    expect(lessonHref({ courseId: COURSE, coursePublished: true, lesson: { ...lesson, type: "video" } })).toBe(`/learn/${COURSE}/${LESSON}`);
    expect(lessonHref({ courseId: COURSE, coursePublished: true, lesson: { ...lesson, type: "quiz" } })).toBe(`/learn/${COURSE}/${LESSON}`);
  });

  it("each parser reads back what its builder makes", () => {
    const ids = { courseId: COURSE, lessonId: LESSON };
    expect(parseCoursePath(courseHref(COURSE))).toEqual({ courseId: COURSE });
    expect(parsePublicLessonPath(publicLessonPath(ids))).toEqual(ids);
    expect(parsePlayerLessonPath(playerLessonPath(ids))).toEqual(ids);
    expect(parseExamPath(examPath(COURSE))).toEqual({ courseId: COURSE });
  });

  it("lower upper-case ids and ignore the query and hash", () => {
    const upper = { course: COURSE.toUpperCase(), lesson: LESSON.toUpperCase() };
    expect(parseCoursePath(`/courses/${upper.course}?x=1`)).toEqual({ courseId: COURSE });
    expect(parsePublicLessonPath(`/courses/${upper.course}/${upper.lesson}#top`)).toEqual({ courseId: COURSE, lessonId: LESSON });
    expect(parsePlayerLessonPath(`/learn/${upper.course}/${upper.lesson}?t=1`)).toEqual({ courseId: COURSE, lessonId: LESSON });
    expect(parseExamPath(`/learn/${upper.course}/exam?x=1`)).toEqual({ courseId: COURSE });
  });

  it("refuse anything that is not a well-formed UUID, a slug included", () => {
    const short = "0190a1b2-0000-7000-8000-00000000000";
    for (const path of ["/courses/sql", "/courses/", `/courses/${short}`, `/courses/${COURSE}/`, `/courses/${COURSE}x`, `/learn/${COURSE}`]) {
      expect(parseCoursePath(path), path).toBeNull();
    }
    for (const path of [`/courses/sql/${LESSON}`, `/courses/${COURSE}/select-basics`, `/courses/${COURSE}`, `/courses/${COURSE}/${LESSON}/x`, `/courses/${COURSE}/${short}`, `/learn/${COURSE}/${LESSON}`]) {
      expect(parsePublicLessonPath(path), path).toBeNull();
    }
    for (const path of [`/learn/${COURSE}/exam`, `/learn/${COURSE}`, `/learn/sql/${LESSON}`, `/learn/${COURSE}/${LESSON}/x`, `/courses/${COURSE}/${LESSON}`]) {
      expect(parsePlayerLessonPath(path), path).toBeNull();
    }
    for (const path of ["/learn/sql/exam", `/learn/${COURSE}/exam/x`, `/learn/${COURSE}/${LESSON}`]) {
      expect(parseExamPath(path), path).toBeNull();
    }
  });

  it("know a public lesson page by its shape, for the CSP and ad pages", () => {
    expect(isPublicLessonPage(publicLessonPath({ courseId: COURSE, lessonId: LESSON }))).toBe(true);
    expect(isPublicLessonPage(courseHref(COURSE))).toBe(false);
    expect(isPublicLessonPage(`${publicLessonPath({ courseId: COURSE, lessonId: LESSON })}/x`)).toBe(false);
  });

  it("know the author's lesson editor, only with well-formed ids, for the CSP", () => {
    const editor = `/author/courses/${COURSE}/lessons/${LESSON}`;
    expect(parseLessonEditorPath(`${editor.replace(LESSON, LESSON.toUpperCase())}?x=1#top`)).toEqual({ courseId: COURSE, lessonId: LESSON });
    expect(isLessonEditorPage(editor)).toBe(true);
    for (const path of [
      "/author",
      `/author/courses/${COURSE}`,
      `/author/courses/${COURSE}/lessons`,
      `/author/courses/${COURSE}/exam`,
      `/author/courses/${COURSE}/lessons/${LESSON}/x`,
      `/author/courses/sql/lessons/${LESSON}`,
      `/author/courses/${COURSE}/lessons/joins`,
      `/x${editor}`,
      publicLessonPath({ courseId: COURSE, lessonId: LESSON }),
      playerLessonPath({ courseId: COURSE, lessonId: LESSON }),
    ]) {
      expect(isLessonEditorPage(path), path).toBe(false);
    }
  });
});
