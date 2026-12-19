import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import CoursePage from "~/pages/author/courses/[id]/index.vue";
import NewCourseForm from "../NewCourseForm.vue";

// M20 part B: no slug box in New course or course settings, and a read-only Address with Copy and Open.

const rpc = vi.hoisted(() => ({ course: { get: vi.fn(), create: vi.fn(), update: vi.fn() }, category: { list: vi.fn() } }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));
const confirm = vi.hoisted(() => vi.fn());
vi.mock("~/utils/confirm", () => ({ useConfirm: () => confirm }));
mockNuxtImport("useToast", () => () => ({ add: vi.fn() }));

const COURSE_ID = "11111111-1111-4111-8111-111111111111";

function courseView(status: "draft" | "published") {
  return {
    id: COURSE_ID,
    slug: "intro",
    title: "Intro",
    summary: "",
    description: "",
    categoryId: null,
    accessType: "free",
    status,
    coverUrl: null,
    examQuestionsPerTry: 20,
    examPoolSize: 0,
    examPoolMinimum: 40,
    publishProblems: [],
    publishedAt: null,
    version: 2,
    sections: [],
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  rpc.category.list.mockResolvedValue([]);
});

async function openCourse(status: "draft" | "published") {
  rpc.course.get.mockResolvedValue(courseView(status));
  const wrapper = await mountSuspended(CoursePage, { route: `/author/courses/${COURSE_ID}` });
  await flushPromises();
  return wrapper;
}

describe("Replace from course file (M22)", () => {
  it.each(["published", "unpublished"] as const)("has no button on a %s course", async (status) => {
    rpc.course.get.mockResolvedValue({ ...courseView("published"), status });
    const wrapper = await mountSuspended(CoursePage, { route: `/author/courses/${COURSE_ID}` });
    await flushPromises();
    expect(wrapper.find("[data-testid=course-replace-open]").exists()).toBe(false);
  });

  it("has the button on a draft", async () => {
    const wrapper = await openCourse("draft");
    expect(wrapper.get("[data-testid=course-replace-open]").text()).toBe("Replace from course file");
  });

  it("asks first with the exact warning, and opens the file step only after a yes", async () => {
    const wrapper = await openCourse("draft");
    confirm.mockResolvedValueOnce(false);
    await wrapper.get("[data-testid=course-replace-open]").trigger("click");
    await flushPromises();
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({
      description: "This replaces all lessons, quizzes and exam questions in this draft. The course address stays the same.",
    }));
    expect(document.body.querySelector("[data-testid=course-replace-file]")).toBeNull();
    confirm.mockResolvedValueOnce(true);
    await wrapper.get("[data-testid=course-replace-open]").trigger("click");
    await flushPromises();
    expect(document.body.querySelector("[data-testid=course-replace-file]")).not.toBeNull();
    wrapper.unmount();
  });
});

describe("New course", () => {
  it("asks for a title only: no slug box", async () => {
    const wrapper = await mountSuspended(NewCourseForm);
    expect(wrapper.text()).not.toMatch(/slug/i);
    expect(wrapper.findAll("input")).toHaveLength(1);
  });
});

describe("course settings", () => {
  it("has no slug box, and a draft course's address goes live at publish, with no Open", async () => {
    const wrapper = await openCourse("draft");
    expect(wrapper.find("[data-testid=course-slug]").exists()).toBe(false);
    expect(wrapper.text()).not.toMatch(/slug/i);
    const box = wrapper.get("[data-testid=author-address]");
    expect(box.text()).toContain("Course address");
    expect(box.get("[data-testid=author-address-url]").text()).toContain(`/courses/${COURSE_ID}`);
    expect(box.get("[data-testid=author-address-note]").text()).toContain("goes live when you publish the course");
    expect(box.find("[data-testid=author-address-open]").exists()).toBe(false);
  });

  it("opens the address of a published course", async () => {
    const wrapper = await openCourse("published");
    expect(wrapper.get("[data-testid=author-address-open]").attributes("href")).toBe(`/courses/${COURSE_ID}`);
    expect(wrapper.find("[data-testid=author-address-note]").exists()).toBe(false);
  });

  it("saves without a slug", async () => {
    rpc.course.update.mockResolvedValue(courseView("draft"));
    const wrapper = await openCourse("draft");
    await wrapper.get("#course-details input[maxlength='120']").setValue("Intro, renamed");
    await wrapper.get("#course-details").trigger("submit");
    await flushPromises();
    expect(rpc.course.update).toHaveBeenCalled();
    expect(rpc.course.update.mock.calls[0]![0]).not.toHaveProperty("slug");
  });
});
