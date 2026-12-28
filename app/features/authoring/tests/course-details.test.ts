import * as v from "valibot";
import { describe, expect, it } from "vitest";
import type { CourseView } from "#shared/contracts/course";
import { NO_CATEGORY, courseDetailsSchema, courseToDetails, detailsToRequest } from "~/features/authoring/schemas/course-details";

function courseView(changes: Partial<CourseView> = {}): CourseView {
  return {
    id: "c-1", slug: "intro", title: "Intro", summary: "Short", description: "Long", categoryId: "cat-1", accessType: "free",
    status: "draft", coverUrl: null, examEnabled: true, examQuestionsPerTry: 25, examPoolSize: 0, examPoolMinimum: 50,
    publishProblems: [], publishedAt: null, version: 1, liveVersion: 1, update: null, takenDown: null, archivedAt: null, sections: [],
    ...changes,
  };
}

describe("course details", () => {
  it("a course goes to the form and back to a request unchanged, with nothing else of the course", () => {
    const fields = { title: "Intro", summary: "Short", description: "Long", categoryId: "cat-1", examQuestionsPerTry: 25 };
    expect(courseToDetails(courseView())).toEqual(fields);
    expect(detailsToRequest(v.parse(courseDetailsSchema, courseToDetails(courseView())))).toEqual(fields);
  });

  it("no category is its own value in the form and null in the request", () => {
    const details = courseToDetails(courseView({ categoryId: null }));
    expect(details.categoryId).toBe(NO_CATEGORY);
    expect(detailsToRequest(details).categoryId).toBeNull();
  });

  it("the schema trims text and refuses an empty title and too few questions per try", () => {
    const details = courseToDetails(courseView());
    expect(v.parse(courseDetailsSchema, { ...details, title: "  Intro  " }).title).toBe("Intro");
    expect(v.safeParse(courseDetailsSchema, { ...details, title: " " }).success).toBe(false);
    expect(v.safeParse(courseDetailsSchema, { ...details, examQuestionsPerTry: 0 }).success).toBe(false);
  });
});
