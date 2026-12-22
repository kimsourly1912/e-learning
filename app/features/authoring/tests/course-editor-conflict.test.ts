import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { ORPCError } from "@orpc/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setSignedIn } from "~/features/auth";
import CoursePage from "~/pages/author/courses/[id]/index.vue";
import CoverPanel from "~/features/authoring/components/CoverPanel.vue";

// The course editor after a 409 from something other than the details save: another tab moved the course on. What the
// author typed stays until they choose the latest version, and no change is sent again by itself. And while a save is on
// its way, nothing can be typed that its answer would overwrite.

const rpc = vi.hoisted(() => ({
  course: { get: vi.fn(), update: vi.fn(), uploadCover: vi.fn(), publish: vi.fn() },
  category: { list: vi.fn() },
}));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));
mockNuxtImport("useToast", () => () => ({ add: vi.fn() }));

const COURSE_ID = "11111111-1111-4111-8111-111111111111";

function courseView(changes: Record<string, unknown> = {}) {
  return {
    id: COURSE_ID, slug: "intro", title: "Intro", summary: "", description: "", categoryId: null, accessType: "free",
    status: "draft", coverUrl: null, examEnabled: false, examQuestionsPerTry: 20, examPoolSize: 0, examPoolMinimum: 40,
    publishProblems: [], publishedAt: null, version: 1, liveVersion: 1, hasUpdate: false, update: null, sections: [],
    ...changes,
  };
}

/** The course as another tab left it. */
const newer = courseView({ summary: "From the other tab", version: 7, liveVersion: 7 });
const conflict = () => new ORPCError("VERSION_CONFLICT", { status: 409, data: { currentVersion: 7 } });

const openCourse = () => mountSuspended(CoursePage, { route: `/author/courses/${COURSE_ID}` });
let wrapper: Awaited<ReturnType<typeof openCourse>>;

beforeEach(async () => {
  vi.resetAllMocks();
  setSignedIn(true);
  rpc.category.list.mockResolvedValue([]);
  rpc.course.get.mockResolvedValueOnce(courseView()).mockResolvedValue(newer);
  wrapper = await openCourse();
  await flushPromises();
});
afterEach(() => {
  wrapper.unmount();
  document.body.innerHTML = "";
});

function summaryBox() {
  const label = wrapper.findAll("label").find((item) => item.text() === "Summary")!;
  return wrapper.get<HTMLTextAreaElement>(`#${label.attributes("for")}`);
}

const conflictShown = () => wrapper.find("[data-testid=version-conflict]").exists();

/** Types a summary, then picks a cover that the server refuses with 409. */
async function typeThenRefusedCover() {
  await summaryBox().setValue("Typed here");
  rpc.course.uploadCover.mockRejectedValueOnce(conflict());
  wrapper.findAllComponents(CoverPanel)[0]!.vm.$emit("pick", new File(["x"], "cover.png", { type: "image/png" }));
  await flushPromises();
}

async function saveDetails() {
  await wrapper.get("form#course-details").trigger("submit");
  await flushPromises();
}

describe("a cover upload that gets 409", () => {
  it("keeps the typed details, shows the version notice, and a save still sends the old version", async () => {
    await typeThenRefusedCover();
    expect(rpc.course.uploadCover).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: COURSE_ID, expectedVersion: 1 }));
    expect(rpc.course.get).toHaveBeenCalledTimes(2);
    expect(summaryBox().element.value).toBe("Typed here");
    expect(conflictShown()).toBe(true);

    // The form still holds edits made on version 1, so the server must be able to refuse them.
    rpc.course.update.mockRejectedValueOnce(conflict());
    await saveDetails();
    expect(rpc.course.update).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ expectedVersion: 1, summary: "Typed here" }));
    expect(summaryBox().element.value).toBe("Typed here");
    expect(conflictShown()).toBe(true);
  });

  it("\"Load the latest version\" puts the saved text in the form, and the next save sends the new version", async () => {
    await typeThenRefusedCover();
    await wrapper.get("[data-testid=version-conflict] button").trigger("click");
    await flushPromises();
    expect(summaryBox().element.value).toBe("From the other tab");
    expect(conflictShown()).toBe(false);
    // The course is already here: nothing is loaded again.
    expect(rpc.course.get).toHaveBeenCalledTimes(2);

    rpc.course.update.mockResolvedValueOnce({ ...newer, summary: "Typed after", version: 8, liveVersion: 8 });
    await summaryBox().setValue("Typed after");
    await saveDetails();
    expect(rpc.course.update).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ expectedVersion: 7, summary: "Typed after" }));
    expect(conflictShown()).toBe(false);
  });
});

describe("a details save on its way", () => {
  it("turns the fields off until the answer is in: letters typed meanwhile would be overwritten by it", async () => {
    let finish: (value: unknown) => void = () => {};
    rpc.course.update.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    await summaryBox().setValue("Typed here");
    await saveDetails();
    expect(rpc.course.update).toHaveBeenCalledTimes(1);
    expect(summaryBox().element.disabled).toBe(true);
    finish(courseView({ summary: "Typed here", version: 2, liveVersion: 2 }));
    await flushPromises();
    expect(summaryBox().element.disabled).toBe(false);
  });
});

describe("Publish that gets 409", () => {
  it("loads the course again, publishes nothing twice, and the next press sends the new version", async () => {
    const inBody = (text: string) => [...document.querySelectorAll("button")].find((button) => button.textContent?.trim() === text)!;
    rpc.course.publish.mockRejectedValueOnce(conflict());
    await wrapper.findAll("button").find((button) => button.text() === "Review & publish")!.trigger("click");
    await flushPromises();
    inBody("Publish course").click();
    await flushPromises();
    expect(rpc.course.publish).toHaveBeenCalledExactlyOnceWith({ id: COURSE_ID, expectedVersion: 1 });
    expect(rpc.course.get).toHaveBeenCalledTimes(2);
    // Nothing was typed, so the form takes the latest course and there is nothing to choose.
    expect(summaryBox().element.value).toBe("From the other tab");
    expect(conflictShown()).toBe(false);

    // The dialog stays open: the author looks again and presses again.
    rpc.course.publish.mockResolvedValueOnce({ ...newer, status: "published", version: 8, liveVersion: 8 });
    inBody("Publish course").click();
    await flushPromises();
    expect(rpc.course.publish).toHaveBeenCalledTimes(2);
    expect(rpc.course.publish).toHaveBeenLastCalledWith({ id: COURSE_ID, expectedVersion: 7 });
  });
});
