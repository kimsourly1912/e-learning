import { describe, expect, it } from "vitest";
import type { CourseUpdateReview } from "#shared/contracts/course-update";
import { REVIEW_FILE_HINT, reviewFieldLabels, reviewGroups, reviewIsEmpty, reviewWarningMessage } from "~/features/authoring/utils/course-update";

const EMPTY: CourseUpdateReview = {
  version: 4,
  liveVersion: 2,
  courseFields: [],
  sections: { added: [], changed: [], removed: [] },
  lessons: { added: [], changed: [], removed: [] },
  questions: { added: [], changed: [], removed: [] },
  examPool: { before: 40, after: 40 },
  problems: [],
  warnings: [],
};

describe("reviewFieldLabels", () => {
  it("words column names the way an author reads them, each once", () => {
    expect(reviewFieldLabels(["pdfKey", "coverKey", "documentBody"])).toEqual(["PDF changed / removed", "Cover image changed", "Text changed"]);
    // The title and its hidden address are one change.
    expect(reviewFieldLabels(["title", "slug", "sortOrder"])).toEqual(["Title", "Position"]);
  });

  it("never shows a column name for a field it knows", () => {
    const known = ["title", "summary", "description", "coverKey", "categoryId", "examEnabled", "examQuestionsPerTry", "durationSeconds", "videoSource", "videoRef", "documentBody", "pdfKey", "sectionId", "sortOrder", "lessonId", "type", "prompt", "contentJson", "answerKeyJson", "explanation"];
    for (const label of reviewFieldLabels(known)) expect(label).not.toMatch(/Key$|Json$|Id$|^[a-z]+[A-Z]/);
  });

  it("states the course-file hint once, in plain words", () => {
    expect(REVIEW_FILE_HINT).toBe("After a replace from a course file, the cover and lessons with images show as changed even when the pictures are the same.");
  });
});

describe("reviewGroups", () => {
  it("lists added, changed (with field words) and removed lines for sections, lessons and questions", () => {
    const groups = reviewGroups({
      ...EMPTY,
      sections: { added: [{ id: "s2", title: "Advanced" }], changed: [], removed: [] },
      lessons: {
        added: [{ id: "l9", title: "Joins", type: "video" }],
        changed: [{ item: { id: "l1", title: "What is SQL?", type: "document" }, fields: ["documentBody", "pdfKey"] }],
        removed: [{ id: "l2", title: "Old quiz", type: "quiz" }],
      },
      questions: {
        added: [{ id: "q1", prompt: "Which keyword filters?", pool: "exam", lessonTitle: null }],
        changed: [{ item: { id: "q2", prompt: "SELECT reads?", pool: "lesson", lessonTitle: "Check yourself" }, fields: ["contentJson"] }],
        removed: [],
      },
    });
    expect(groups.map((group) => group.key)).toEqual(["sections", "lessons", "questions"]);
    expect(groups[0]).toMatchObject({ added: ["Advanced"], changed: [], removed: [] });
    expect(groups[1]).toMatchObject({
      added: ["Joins (video)"],
      changed: [{ label: "What is SQL? (document)", fields: ["Text changed", "PDF changed / removed"] }],
      removed: ["Old quiz (quiz)"],
    });
    expect(groups[2]).toMatchObject({
      added: ["Which keyword filters? (exam question)"],
      changed: [{ label: "SELECT reads? (quiz: Check yourself)", fields: ["Choices"] }],
    });
  });
});

describe("reviewIsEmpty", () => {
  it("is true only when nothing changed, the pool included", () => {
    expect(reviewIsEmpty(EMPTY)).toBe(true);
    expect(reviewIsEmpty({ ...EMPTY, courseFields: ["title"] })).toBe(false);
    expect(reviewIsEmpty({ ...EMPTY, examPool: { before: 40, after: 41 } })).toBe(false);
    expect(reviewIsEmpty({ ...EMPTY, lessons: { added: [{ id: "l", title: "t", type: "video" }], changed: [], removed: [] } })).toBe(false);
  });
});

describe("reviewWarningMessage", () => {
  it("says how many learners are in progress and what it means for them", () => {
    expect(reviewWarningMessage({ code: "LESSONS_ADDED", lessons: 2, learnersInProgress: 3 })).toBe("2 lessons added. 3 learners are still in progress. They will have more to do before they finish.");
    expect(reviewWarningMessage({ code: "LESSONS_REMOVED", lessons: 1, learnersInProgress: 1 })).toBe("1 lesson removed. 1 learner is still in progress. They lose their progress on it.");
    expect(reviewWarningMessage({ code: "LESSONS_REMOVED", lessons: 2, learnersInProgress: 0 })).toContain("No learner is in progress.");
  });
});
