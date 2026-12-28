import { describe, expect, it } from "vitest";
import type { CourseView } from "#shared/contracts/course";
import {
  examPoolPercent,
  findPreviewLessonId,
  isReadOnly,
  listPublishChecks,
  needsPublishing,
  outlineLine,
} from "~/features/authoring/utils/course-editor";

const UPDATE = { id: "u-1", version: 5, baseVersion: 2, createdAt: 1, updatedAt: 2 };

function courseView(changes: Partial<CourseView> = {}): CourseView {
  return {
    id: "c-1", slug: "intro", title: "Intro", summary: "", description: "", categoryId: null, accessType: "free",
    status: "draft", coverUrl: null, examEnabled: true, examQuestionsPerTry: 20, examPoolSize: 0, examPoolMinimum: 40,
    publishProblems: [], publishedAt: null, version: 1, liveVersion: 1, update: null, takenDown: null, archivedAt: null, sections: [],
    ...changes,
  };
}

type Lesson = CourseView["sections"][number]["lessons"][number];

function lesson(changes: Partial<Lesson>): Lesson {
  return { id: "l-1", type: "video", title: "A lesson", durationSeconds: 60, hasPdf: false, questionCount: 0, version: 1, ...changes };
}

function section(lessons: Lesson[]) {
  return { id: `s-${lessons.length}`, title: "A section", version: 1, lessons };
}

describe("listPublishChecks", () => {
  it("lists every check in a fixed order, and says which are done", () => {
    expect(listPublishChecks(courseView({ publishProblems: ["EXAM_POOL_TOO_SMALL", "CATEGORY_MISSING"] }))).toEqual([
      { problem: "CATEGORY_MISSING", done: false },
      { problem: "NO_LESSONS", done: true },
      { problem: "QUIZ_WITHOUT_QUESTIONS", done: true },
      { problem: "EXAM_POOL_TOO_SMALL", done: false },
    ]);
  });

  it("leaves the pool check out while the exam is off", () => {
    expect(listPublishChecks(courseView({ examEnabled: false })).map((check) => check.problem)).not.toContain("EXAM_POOL_TOO_SMALL");
  });
});

describe("what a course's status allows", () => {
  it.each([
    { status: "draft", update: null, readOnly: false, publishing: true },
    { status: "published", update: null, readOnly: true, publishing: false },
    { status: "unpublished", update: null, readOnly: true, publishing: true },
    { status: "published", update: UPDATE, readOnly: false, publishing: false },
    { status: "unpublished", update: UPDATE, readOnly: false, publishing: false },
  ] as const)("$status with update $update.id: read-only $readOnly, publish checklist $publishing", (row) => {
    const { status, update, readOnly, publishing } = row;
    const course = courseView({ status, update });
    expect(isReadOnly(course)).toBe(readOnly);
    expect(needsPublishing(course)).toBe(publishing);
  });
});

describe("findPreviewLessonId", () => {
  it("skips empty sections and a quiz with no question, which learners don't see", () => {
    const sections = [section([]), section([lesson({ id: "empty-quiz", type: "quiz" }), lesson({ id: "video" })])];
    expect(findPreviewLessonId(courseView({ sections }))).toBe("video");
  });

  it("opens a quiz that has a question", () => {
    expect(findPreviewLessonId(courseView({ sections: [section([lesson({ id: "quiz", type: "quiz", questionCount: 1 })])] }))).toBe("quiz");
  });

  it("is null when a learner would see no lesson", () => {
    expect(findPreviewLessonId(courseView())).toBeNull();
    expect(findPreviewLessonId(courseView({ sections: [section([lesson({ type: "quiz" })])] }))).toBeNull();
  });
});

describe("outlineLine", () => {
  it("counts sections and lessons, with one of each in the singular", () => {
    expect(outlineLine(courseView())).toBe("0 sections · 0 lessons");
    expect(outlineLine(courseView({ sections: [section([lesson({})])] }))).toBe("1 section · 1 lesson");
    expect(outlineLine(courseView({ sections: [section([lesson({})]), section([lesson({}), lesson({})])] }))).toBe("2 sections · 3 lessons");
  });
});

describe("examPoolPercent", () => {
  it.each([
    { size: 0, minimum: 40, percent: 0 },
    { size: 13, minimum: 40, percent: 33 },
    { size: 40, minimum: 40, percent: 100 },
    { size: 90, minimum: 40, percent: 100 },
    { size: 0, minimum: 0, percent: 100 },
  ])("$size of $minimum is $percent", ({ size, minimum, percent }) => {
    expect(examPoolPercent(courseView({ examPoolSize: size, examPoolMinimum: minimum }))).toBe(percent);
  });
});
