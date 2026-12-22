import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setSignedIn } from "~/features/auth";
import CoursePage from "~/pages/author/courses/[id]/index.vue";
import CoverPanel from "~/features/authoring/components/CoverPanel.vue";
import NewCourseForm from "~/features/authoring/components/NewCourseForm.vue";

// M20 part B: no slug box in New course or course settings, and a read-only Address with Copy and Open.

const rpc = vi.hoisted(() => ({ course: { get: vi.fn(), create: vi.fn(), update: vi.fn(), uploadCover: vi.fn(), removeCover: vi.fn() }, category: { list: vi.fn() } }));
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

interface CourseViewOptions {
  status: "draft" | "published";
  update?: UpdateInfo | null;
}

function courseView(options: CourseViewOptions) {
  const { status, update = null } = options;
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
  rpc.course.get.mockResolvedValue(courseView({ status }));
  const wrapper = await mountSuspended(CoursePage, { route: `/author/courses/${COURSE_ID}` });
  await flushPromises();
  return wrapper;
}

/** "Replace from file" in the header's More actions menu, opened first if it isn't (the menu is drawn in the body). */
async function replaceItem(wrapper: Awaited<ReturnType<typeof mountSuspended>>) {
  const find = () => document.querySelector<HTMLElement>("[data-testid=course-replace-open]");
  if (!find()) {
    await wrapper.get("[data-testid=course-more-actions]").trigger("click");
    await flushPromises();
  }
  return find()!;
}

describe("Replace from course file (M22)", () => {
  it.each(["published", "unpublished"] as const)("has the button on a %s course too: the file goes into its private update", async (status) => {
    rpc.course.get.mockResolvedValue({ ...courseView({ status: "published" }), status });
    const wrapper = await mountSuspended(CoursePage, { route: `/author/courses/${COURSE_ID}` });
    await flushPromises();
    confirm.mockResolvedValueOnce(false);
    (await replaceItem(wrapper)).click();
    await flushPromises();
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({
      description: expect.stringContaining("Learners see nothing until you publish it."),
    }));
    wrapper.unmount();
  });

  it("has the button on a draft", async () => {
    const wrapper = await openCourse("draft");
    expect((await replaceItem(wrapper)).textContent?.trim()).toBe("Replace from file");
    wrapper.unmount();
  });

  it("asks first with the exact warning, and opens the file step only after a yes", async () => {
    const wrapper = await openCourse("draft");
    confirm.mockResolvedValueOnce(false);
    (await replaceItem(wrapper)).click();
    await flushPromises();
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({
      description: "This replaces all lessons, quizzes and exam questions in this draft. The course address stays the same.",
    }));
    expect(document.body.querySelector("[data-testid=course-replace-file]")).toBeNull();
    confirm.mockResolvedValueOnce(true);
    (await replaceItem(wrapper)).click();
    await flushPromises();
    expect(document.body.querySelector("[data-testid=course-replace-file]")).not.toBeNull();
    wrapper.unmount();
  });

  it("is off, with the reason as visible text, while the details form has unsaved edits", async () => {
    const wrapper = await openCourse("draft");
    expect((await replaceItem(wrapper)).hasAttribute("data-disabled")).toBe(false);
    const titleLabel = wrapper.findAll("label").find((label) => label.text() === "Title")!;
    await wrapper.get(`#${titleLabel.attributes("for")}`).setValue("Intro, changed");
    await flushPromises();
    const item = await replaceItem(wrapper);
    expect(item.hasAttribute("data-disabled")).toBe(true);
    expect(item.textContent).toContain("Save or discard your edits first");
    item.click();
    await flushPromises();
    expect(confirm).not.toHaveBeenCalled();
    wrapper.unmount();
  });

  it("is off, with the reason as visible text, while a cover image is uploading", async () => {
    let finish: (value: unknown) => void = () => {};
    rpc.course.uploadCover.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const wrapper = await openCourse("draft");
    wrapper.findAllComponents(CoverPanel)[0]!.vm.$emit("pick", new File(["x"], "cover.png", { type: "image/png" }));
    await flushPromises();
    expect((await replaceItem(wrapper)).hasAttribute("data-disabled")).toBe(true);
    expect((await replaceItem(wrapper)).textContent).toContain("Wait for the cover image to finish saving");
    finish({ ...courseView({ status: "draft" }), version: 3 });
    await flushPromises();
    expect((await replaceItem(wrapper)).hasAttribute("data-disabled")).toBe(false);
    wrapper.unmount();
  });
});

describe("Remove the cover", () => {
  it("asks first, and removes only after a yes", async () => {
    rpc.course.get.mockResolvedValue({ ...courseView({ status: "draft" }), coverUrl: "/files/covers/a.png" });
    rpc.course.removeCover.mockResolvedValue({ ...courseView({ status: "draft" }), version: 3 });
    const wrapper = await mountSuspended(CoursePage, { route: `/author/courses/${COURSE_ID}` });
    await flushPromises();
    confirm.mockResolvedValueOnce(false);
    await wrapper.get("[data-testid=cover-remove]").trigger("click");
    await flushPromises();
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ title: "Remove the cover image?" }));
    expect(rpc.course.removeCover).not.toHaveBeenCalled();
    confirm.mockResolvedValueOnce(true);
    await wrapper.get("[data-testid=cover-remove]").trigger("click");
    await flushPromises();
    expect(rpc.course.removeCover).toHaveBeenCalledWith({ id: COURSE_ID, expectedVersion: 2 });
    expect(wrapper.find("[data-testid=cover-remove]").exists()).toBe(false);
    wrapper.unmount();
  });
});

describe("Save and Discard", () => {
  it("are always shown and on only with unsaved changes; Discard asks first, then puts the saved text back", async () => {
    const wrapper = await openCourse("draft");
    const off = () => ["details-save", "details-discard"].map((id) => wrapper.get(`[data-testid=${id}]`).attributes("disabled") !== undefined);
    const title = () => wrapper.get<HTMLInputElement>("#course-details input[maxlength='120']");
    expect(off()).toEqual([true, true]);
    await title().setValue("Intro, changed");
    expect(off()).toEqual([false, false]);

    confirm.mockResolvedValueOnce(false);
    await wrapper.get("[data-testid=details-discard]").trigger("click");
    await flushPromises();
    expect(title().element.value).toBe("Intro, changed");

    confirm.mockResolvedValueOnce(true);
    await wrapper.get("[data-testid=details-discard]").trigger("click");
    await flushPromises();
    expect(title().element.value).toBe("Intro");
    expect(off()).toEqual([true, true]);
    expect(rpc.course.update).not.toHaveBeenCalled();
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
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await box.get("[data-testid=author-address-copy]").trigger("click");
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining(`/courses/${COURSE_ID}`));
    expect(box.get("[data-testid=author-address-note]").text()).toContain("goes live when you publish the course");
    expect(box.find("[data-testid=author-address-open]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=course-open]").exists()).toBe(false);
  });

  it("opens the address of a published course", async () => {
    const wrapper = await openCourse("published");
    expect(wrapper.get("[data-testid=author-address-open]").attributes("href")).toBe(`/courses/${COURSE_ID}`);
    expect(wrapper.find("[data-testid=author-address-note]").exists()).toBe(false);
    const open = wrapper.get("[data-testid=course-open]");
    expect(open.attributes()).toMatchObject({ href: `/courses/${COURSE_ID}`, target: "_blank" });
  });

  it("saves without a slug", async () => {
    rpc.course.update.mockResolvedValue(courseView({ status: "draft" }));
    const wrapper = await openCourse("draft");
    await wrapper.get("#course-details input[maxlength='120']").setValue("Intro, renamed");
    await wrapper.get("#course-details").trigger("submit");
    await flushPromises();
    expect(rpc.course.update).toHaveBeenCalled();
    expect(rpc.course.update.mock.calls[0]![0]).not.toHaveProperty("slug");
  });
});
