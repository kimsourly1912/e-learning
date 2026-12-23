import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { enableAutoUnmount, flushPromises } from "@vue/test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setSignedIn } from "~/features/auth";
import CoursesPage from "~/pages/author/index.vue";
import CoursePage from "~/pages/author/courses/[id]/index.vue";
import ReviewPage from "~/pages/author/courses/[id]/review.vue";

// M28: what the author sees while the admin has their course down.

const rpc = vi.hoisted(() => ({ course: { get: vi.fn(), list: vi.fn() }, category: { list: vi.fn() }, courseUpdate: { review: vi.fn() } }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));
mockNuxtImport("useToast", () => () => ({ add: vi.fn() }));

enableAutoUnmount(afterEach);

const COURSE_ID = "11111111-1111-4111-8111-111111111111";

const view = {
  id: COURSE_ID,
  slug: "intro",
  title: "Intro",
  summary: "",
  description: "",
  categoryId: null,
  accessType: "free",
  status: "unpublished",
  coverUrl: null,
  examEnabled: false,
  examQuestionsPerTry: 20,
  examPoolSize: 0,
  examPoolMinimum: 40,
  publishProblems: [],
  publishedAt: 1,
  version: 2,
  liveVersion: 2,
  hasUpdate: false,
  update: null,
  takenDown: { at: Date.UTC(2026, 11, 20), reason: "Copied from a book" },
  sections: [],
};

beforeEach(() => {
  vi.resetAllMocks();
  setSignedIn(true);
  rpc.category.list.mockResolvedValue([]);
});

async function openCourse(course: object) {
  rpc.course.get.mockResolvedValue(course);
  const wrapper = await mountSuspended(CoursePage, { route: `/author/courses/${COURSE_ID}` });
  await flushPromises();
  return wrapper;
}

describe("a taken-down course in the author area", () => {
  it("shows the date and the reason, and turns Publish off", async () => {
    const wrapper = await openCourse(view);
    const notice = wrapper.get("[data-testid=taken-down-notice]").text();
    expect(notice).toContain("20 December 2026");
    expect(notice).toContain("Copied from a book");
    expect(notice).toContain("you can't publish it until the admin restores it");
    const publish = wrapper.findAll("button").filter((button) => button.text().includes("Review & publish"));
    expect(publish.length).toBeGreaterThan(0);
    for (const button of publish) expect(button.attributes("disabled")).toBeDefined();
  });

  it("shows no notice and leaves Publish on otherwise", async () => {
    const wrapper = await openCourse({ ...view, takenDown: null });
    expect(wrapper.find("[data-testid=taken-down-notice]").exists()).toBe(false);
    const publish = wrapper.findAll("button").find((button) => button.text().includes("Review & publish"))!;
    expect(publish.attributes("disabled")).toBeUndefined();
  });

  it("is badged in the course list", async () => {
    rpc.course.list.mockResolvedValue([{ id: COURSE_ID, title: "Intro", status: "published", coverUrl: null, hasUpdate: false, takenDown: true, updatedAt: 1 }]);
    const wrapper = await mountSuspended(CoursesPage, { route: "/author" });
    await flushPromises();
    expect(wrapper.get("[data-testid=course-taken-down]").text()).toBe("Taken down");
  });
});

describe("the update review of a taken-down course", () => {
  it("turns Publish update off and says why", async () => {
    const changes = { added: [], changed: [], removed: [] };
    rpc.course.get.mockResolvedValue(view);
    rpc.courseUpdate.review.mockResolvedValue({ version: 2, liveVersion: 2, courseFields: ["title"], sections: changes, lessons: changes, questions: changes, examPool: { before: 0, after: 0 }, problems: [], warnings: [] });
    const wrapper = await mountSuspended(ReviewPage, { route: `/author/courses/${COURSE_ID}/review` });
    await flushPromises();
    expect(wrapper.get("[data-testid=publish-update]").attributes("disabled")).toBeDefined();
    expect(wrapper.get("[data-testid=publish-update-taken-down]").text()).toContain("until the admin restores it");
  });
});
