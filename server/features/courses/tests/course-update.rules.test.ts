import { describe, expect, it } from "vitest";
import { matchCourseIds, newIdsOnly } from "#server/features/courses/course-match.rules";
import { changedCourseFields, changesContent, compareRows, editedOnSite, unusedKeys } from "#server/features/courses/course-update.rules";

// Pure rules of private course updates (M23): matching a course file to a course's rows, and comparing an update with
// the live rows.

function counter() {
  let n = 0;
  return () => `new-${(n += 1)}`;
}

describe("editedOnSite", () => {
  it("a draft: edited when no file was ever saved, or its version moved since", () => {
    const draft = { status: "draft" as const, update: null };
    expect(editedOnSite({ ...draft, version: 1, fileVersion: null })).toBe(true);
    expect(editedOnSite({ ...draft, version: 13, fileVersion: 12 })).toBe(true);
    expect(editedOnSite({ ...draft, version: 12, fileVersion: 12 })).toBe(false);
  });

  it("an open update: its own two numbers decide, whatever the live course's say", () => {
    for (const status of ["published", "unpublished"] as const) {
      const edited = (update: { version: number; fileVersion: number | null }, live = { version: 12, fileVersion: 12 as number | null }) =>
        editedOnSite({ status, ...live, update });
      expect(edited({ version: 30, fileVersion: null }), status).toBe(true);
      expect(edited({ version: 31, fileVersion: 30 }), status).toBe(true);
      expect(edited({ version: 30, fileVersion: 30 }, { version: 13, fileVersion: null }), status).toBe(false);
    }
  });

  it("a course that has left draft with no open update: null, never false, also when the numbers match", () => {
    for (const status of ["published", "unpublished"] as const) {
      for (const fileVersion of [null, 12, 13]) expect(editedOnSite({ status, version: 13, fileVersion, update: null }), `${status} ${fileVersion}`).toBeNull();
    }
  });
});

describe("matchCourseIds", () => {
  const content = {
    sections: [{ id: "s1", title: "Basics" }, { id: "s2", title: "Basics" }],
    lessons: [{ id: "l1", title: "Intro", type: "video" }, { id: "l2", title: "Intro", type: "document" }],
    questions: [
      { id: "q1", pool: "lesson" as const, lessonId: "l9", prompt: "Why?" },
      { id: "q2", pool: "exam" as const, lessonId: null, prompt: "Why?" },
    ],
  };

  it("matches by title (and type, prompt) in order; repeats take the next row; the rest get new ids", () => {
    const ids = matchCourseIds({ content, newId: counter() });
    expect([ids.section("Basics"), ids.section("Basics"), ids.section("Basics")]).toEqual(["s1", "s2", "new-1"]);
    expect(ids.lesson({ title: "Intro", type: "document" })).toBe("l2");
    expect(ids.lesson({ title: "Intro", type: "quiz" })).toBe("new-2");
    expect(ids.lesson({ title: "Intro, renamed", type: "video" })).toBe("new-3");
    // A quiz question matches only inside its matched lesson; an exam question only in the pool.
    expect(ids.quizQuestion({ lessonId: "l1", prompt: "Why?" })).toBe("new-4");
    expect(ids.quizQuestion({ lessonId: "l9", prompt: "Why?" })).toBe("q1");
    expect(ids.examQuestion("Why?")).toBe("q2");
  });

  it("newIdsOnly matches nothing", () => {
    const ids = newIdsOnly(counter());
    expect([ids.section("Basics"), ids.lesson({ title: "Intro", type: "video" })]).toEqual(["new-1", "new-2"]);
  });
});

describe("compareRows", () => {
  it("lists added, changed (with field names) and removed rows by id; null equals null", () => {
    const live = [{ id: "a", title: "A", pdf: null }, { id: "b", title: "B", pdf: null }, { id: "c", title: "C", pdf: "x" }];
    const update = [{ id: "c", title: "C", pdf: null }, { id: "a", title: "A", pdf: null }, { id: "d", title: "D", pdf: null }];
    expect(compareRows({ live, update, fields: ["title", "pdf"] })).toEqual({
      added: [{ id: "d", title: "D", pdf: null }],
      changed: [{ row: { id: "c", title: "C", pdf: null }, fields: ["pdf"] }],
      removed: [{ id: "b", title: "B", pdf: null }],
    });
  });

  it("a move or reorder isn't a content change", () => {
    expect(changesContent({ changedFields: ["sortOrder", "sectionId"], contentFields: ["title", "documentBody"] })).toBe(false);
    expect(changesContent({ changedFields: ["sortOrder", "title"], contentFields: ["title", "documentBody"] })).toBe(true);
  });

  it("names the changed course details", () => {
    const live = { title: "A", summary: "", description: "", coverKey: null, categoryId: "c", examEnabled: true, examQuestionsPerTry: 10 };
    expect(changedCourseFields({ live, update: { ...live, title: "B", examEnabled: false } })).toEqual(["title", "examEnabled"]);
  });

  it("unusedKeys: keys the change leaves unused, once each, nulls ignored", () => {
    expect(unusedKeys({ before: ["a", "b", "b", null], after: ["b", "c", null] })).toEqual(["a"]);
  });
});
