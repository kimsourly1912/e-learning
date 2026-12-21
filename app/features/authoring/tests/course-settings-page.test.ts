import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setSignedIn } from "~/features/auth";
import CoursePage from "~/pages/author/courses/[id]/index.vue";
import CoverPanel from "../CoverPanel.vue";
import NewCourseForm from "../NewCourseForm.vue";

// M20 part B: no slug box in New course or course settings, and a read-only Address with Copy and Open.

const rpc = vi.hoisted(() => ({ course: { get: vi.fn(), create: vi.fn(), update: vi.fn(), uploadCover: vi.fn() }, category: { list: vi.fn() } }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));
const confirm = vi.hoisted(() => vi.fn());
vi.mock("~/utils/confirm", () => ({ useConfirm: () => confirm }));
mockNuxtImport("useToast", () => () => ({ add: vi.fn() }));

const COURSE_ID = "11111111-1111-4111-8111-111111111111";

interface UpdateInfo {
  id: string;
  version: number;
  baseVersion: number;
  createdAt: number;
  updatedAt: number;
}

function courseView(status: "draft" | "published", update: UpdateInfo | null = null) {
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
    version: update ? update.version : 2,
    liveVersion: 2,
    hasUpdate: update !== null,
    update,
    sections: [],
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  // These pages need an account (the signed-in middleware).
  setSignedIn(true);
  rpc.category.list.mockResolvedValue([]);
});

async function openCourse(status: "draft" | "published") {
  rpc.course.get.mockResolvedValue(courseView(status));
  const wrapper = await mountSuspended(CoursePage, { route: `/author/courses/${COURSE_ID}` });
  await flushPromises();
  return wrapper;
}

describe("Replace from course file (M22)", () => {
  it.each(["published", "unpublished"] as const)("has the button on a %s course too: the file goes into its private update", async (status) => {
    rpc.course.get.mockResolvedValue({ ...courseView("published"), status });
    const wrapper = await mountSuspended(CoursePage, { route: `/author/courses/${COURSE_ID}` });
    await flushPromises();
    confirm.mockResolvedValueOnce(false);
    await wrapper.get("[data-testid=course-replace-open]").trigger("click");
    await flushPromises();
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({
      description: expect.stringContaining("Learners see nothing until you publish it."),
    }));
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

  it("is off, with the reason as visible text, while the details form has unsaved edits", async () => {
    const wrapper = await openCourse("draft");
    const button = () => wrapper.get("[data-testid=course-replace-open]");
    expect(button().attributes("disabled")).toBeUndefined();
    expect(wrapper.find("[data-testid=course-replace-reason]").exists()).toBe(false);
    const titleLabel = wrapper.findAll("label").find((label) => label.text() === "Title")!;
    await wrapper.get(`#${titleLabel.attributes("for")}`).setValue("Intro, changed");
    await flushPromises();
    expect(button().attributes("disabled")).toBeDefined();
    expect(button().attributes("aria-describedby")).toBe("course-replace-reason");
    expect(wrapper.get("[data-testid=course-replace-reason]").text()).toBe("Save or discard your edits first");
    await button().trigger("click");
    await flushPromises();
    expect(confirm).not.toHaveBeenCalled();
  });

  it("is off, with the reason as visible text, while a cover image is uploading", async () => {
    let finish: (value: unknown) => void = () => {};
    rpc.course.uploadCover.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const wrapper = await openCourse("draft");
    wrapper.findAllComponents(CoverPanel)[0]!.vm.$emit("pick", new File(["x"], "cover.png", { type: "image/png" }));
    await flushPromises();
    expect(wrapper.get("[data-testid=course-replace-open]").attributes("disabled")).toBeDefined();
    expect(wrapper.get("[data-testid=course-replace-reason]").text()).toBe("Wait for the cover image to finish uploading");
    finish({ ...courseView("draft"), version: 3 });
    await flushPromises();
    expect(wrapper.get("[data-testid=course-replace-open]").attributes("disabled")).toBeUndefined();
    expect(wrapper.find("[data-testid=course-replace-reason]").exists()).toBe(false);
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
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await box.get("[data-testid=author-address-copy]").trigger("click");
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining(`/courses/${COURSE_ID}`));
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
