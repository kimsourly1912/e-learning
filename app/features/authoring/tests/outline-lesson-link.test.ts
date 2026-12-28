import { mountSuspended } from "@nuxt/test-utils/runtime";
import { describe, expect, it, vi } from "vitest";
import CourseOutline from "~/features/authoring/components/CourseOutline.vue";
import type { CourseView } from "#shared/contracts/course";

// The lesson's link loads its page fully (decision 0065): the page keeps the CSP it was loaded with, and only the
// lesson page's own allows YouTube thumbnails. So the router must not take the click.

const course: CourseView = {
  id: "c-1", slug: "intro", title: "Intro", summary: "", description: "", categoryId: null, accessType: "free",
  status: "draft", coverUrl: null, examEnabled: true, examQuestionsPerTry: 20, examPoolSize: 0, examPoolMinimum: 40,
  publishProblems: [], publishedAt: null, version: 1, liveVersion: 1, update: null, takenDown: null, archivedAt: null,
  sections: [{ id: "s-1", title: "One", version: 1, lessons: [{ id: "l-1", type: "document", title: "Read this", durationSeconds: 60, hasPdf: false, questionCount: 0, version: 1 }] }],
};

describe("the outline's lesson link", () => {
  it("is a plain link to the lesson's page, which the browser follows", async () => {
    const wrapper = await mountSuspended(CourseOutline, { props: { course } });
    const push = vi.spyOn(useRouter(), "push");
    const link = wrapper.findAll("a").find((each) => each.text() === "Read this")!;
    expect(link.attributes("href")).toBe("/author/courses/c-1/lessons/l-1");
    // happy-dom would load the page for real.
    link.element.addEventListener("click", (event) => event.preventDefault());
    await link.trigger("click");
    expect(push).not.toHaveBeenCalled();
  });
});
