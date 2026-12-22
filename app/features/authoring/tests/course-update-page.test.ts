import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { ORPCError } from "@orpc/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { setSignedIn } from "~/features/auth";
import CoursePage from "~/pages/author/courses/[id]/index.vue";
import ReviewPage from "~/pages/author/courses/[id]/review.vue";

// M23 part B: a course that has left draft opens read-only with Start update; while an update is open every tab edits
// it under a banner; Review lists what changes and publishes the version it described.

const rpc = vi.hoisted(() => ({
  course: { get: vi.fn(), update: vi.fn(), unpublish: vi.fn(), publish: vi.fn() },
  category: { list: vi.fn() },
  courseUpdate: { start: vi.fn(), get: vi.fn(), review: vi.fn(), publish: vi.fn(), discard: vi.fn() },
}));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));
const confirm = vi.hoisted(() => vi.fn());
vi.mock("~/utils/confirm", () => ({ useConfirm: () => confirm }));
const toasts = vi.hoisted(() => ({ add: vi.fn() }));
mockNuxtImport("useToast", () => () => toasts);
const navigate = vi.hoisted(() => vi.fn());
mockNuxtImport("navigateTo", () => navigate);

const COURSE_ID = "11111111-1111-4111-8111-111111111111";
const UPDATE = { id: "u-1", version: 5, baseVersion: 2, createdAt: 1, updatedAt: 2 };

function courseView(update: typeof UPDATE | null = null) {
  return {
    id: COURSE_ID,
    slug: "intro",
    title: "Intro",
    summary: "",
    description: "",
    categoryId: "cat-1",
    accessType: "free",
    status: "published",
    coverUrl: null,
    examEnabled: true,
    examQuestionsPerTry: 20,
    examPoolSize: 40,
    examPoolMinimum: 40,
    publishProblems: [],
    publishedAt: 1,
    version: update ? update.version : 2,
    liveVersion: 2,
    hasUpdate: update !== null,
    update,
    sections: [],
  };
}

const REVIEW = {
  version: 5,
  liveVersion: 2,
  courseFields: ["title", "coverKey"],
  sections: { added: [], changed: [], removed: [] },
  lessons: {
    added: [{ id: "l9", title: "Joins", type: "video" }],
    changed: [{ item: { id: "l1", title: "What is SQL?", type: "document" }, fields: ["documentBody", "pdfKey"] }],
    removed: [{ id: "l2", title: "Old lesson", type: "video" }],
  },
  questions: { added: [], changed: [], removed: [] },
  examPool: { before: 40, after: 42 },
  problems: [],
  warnings: [{ code: "LESSONS_REMOVED", lessons: 1, learnersInProgress: 3 }],
};

const conflict = () => new ORPCError("VERSION_CONFLICT", { status: 409 });

beforeEach(() => {
  vi.resetAllMocks();
  // These pages need an account (the signed-in middleware).
  setSignedIn(true);
  rpc.category.list.mockResolvedValue([]);
});

interface PressMoreOptions {
  wrapper: Awaited<ReturnType<typeof mountSuspended>>;
  testId: string;
}

/** Opens the header's More actions menu and presses one item (the menu is drawn in the body). */
async function pressMore(options: PressMoreOptions) {
  const { wrapper, testId } = options;
  await wrapper.get("[data-testid=course-more-actions]").trigger("click");
  await flushPromises();
  document.querySelector<HTMLElement>(`[data-testid=${testId}]`)!.click();
  await flushPromises();
}

async function openCourse(update: typeof UPDATE | null) {
  rpc.course.get.mockResolvedValue(courseView(update));
  const wrapper = await mountSuspended(CoursePage, { route: `/author/courses/${COURSE_ID}` });
  await flushPromises();
  return wrapper;
}

describe("a published course without an update", () => {
  it("is read-only: Start update is there, nothing can be added, and the details form is off", async () => {
    const wrapper = await openCourse(null);
    expect(wrapper.find("[data-testid=read-only-notice]").exists()).toBe(true);
    expect(wrapper.get("[data-testid=read-only-notice]").text()).toContain("This course is published");
    expect(wrapper.find("[data-testid=update-banner]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=save-actions]").exists()).toBe(false);
    expect(wrapper.text()).not.toContain("Add section");
    expect(wrapper.get("[data-testid=exam-switch]").attributes("disabled")).toBeDefined();
  });

  it("Start update sends the published course's version and then shows the editor with the banner", async () => {
    const wrapper = await openCourse(null);
    rpc.courseUpdate.start.mockResolvedValue(courseView(UPDATE));
    await wrapper.get("[data-testid=start-update]").trigger("click");
    await flushPromises();
    expect(rpc.courseUpdate.start).toHaveBeenCalledWith({ courseId: COURSE_ID, expectedVersion: 2 });
    expect(wrapper.find("[data-testid=read-only-notice]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=update-banner]").exists()).toBe(true);
    expect(wrapper.get("[data-testid=update-banner]").text()).toContain("Learners still see the published version");
  });

  it("a double press (UPDATE_ALREADY_OPEN) loads the course and shows the editor, not a dead end", async () => {
    const wrapper = await openCourse(null);
    rpc.courseUpdate.start.mockRejectedValue(new ORPCError("UPDATE_ALREADY_OPEN", { status: 409 }));
    rpc.course.get.mockResolvedValue(courseView(UPDATE));
    await wrapper.get("[data-testid=start-update]").trigger("click");
    await flushPromises();
    expect(wrapper.find("[data-testid=update-banner]").exists()).toBe(true);
    expect(wrapper.find("[data-testid=read-only-notice]").exists()).toBe(false);
  });
});

describe("a course with an open update", () => {
  it("shows the banner with Review, the update badge and the update's version for the next course-level save", async () => {
    const wrapper = await openCourse(UPDATE);
    expect(wrapper.find("[data-testid=update-banner]").exists()).toBe(true);
    expect(wrapper.get("[data-testid=update-review-link]").attributes("href")).toBe(`/author/courses/${COURSE_ID}/review`);
    // The banner is the only place to publish an update from.
    expect(wrapper.find("[data-testid=publishing]").exists()).toBe(false);
    expect(wrapper.get("[data-testid=update-badge]").text()).toBe("Update in progress");
    rpc.course.update.mockResolvedValue(courseView({ ...UPDATE, version: 6 }));
    const titleLabel = wrapper.findAll("label").find((label) => label.text() === "Title")!;
    await wrapper.get(`#${titleLabel.attributes("for")}`).setValue("Intro 2");
    await wrapper.get("#course-details").trigger("submit");
    await flushPromises();
    expect(rpc.course.update).toHaveBeenCalledWith(expect.objectContaining({ id: COURSE_ID, expectedVersion: 5, title: "Intro 2" }));
  });

  it("Unpublish acts on the published course, so it sends the live version, not the update's", async () => {
    const wrapper = await openCourse(UPDATE);
    confirm.mockResolvedValueOnce(true);
    rpc.course.unpublish.mockResolvedValue({ ...courseView(UPDATE), status: "unpublished" });
    await pressMore({ wrapper, testId: "unpublish" });
    expect(rpc.course.unpublish).toHaveBeenCalledWith({ id: COURSE_ID, expectedVersion: 2 });
  });

  it("Discard asks first and sends the version the page loaded, not a fresher one", async () => {
    const wrapper = await openCourse(UPDATE);
    confirm.mockResolvedValueOnce(false);
    await wrapper.get("[data-testid=update-discard]").trigger("click");
    await flushPromises();
    expect(rpc.courseUpdate.discard).not.toHaveBeenCalled();
    // The update moved on in another tab: the page must not read that version and discard it unseen.
    rpc.courseUpdate.get.mockResolvedValue({ ...UPDATE, version: 9 });
    confirm.mockResolvedValueOnce(true);
    rpc.courseUpdate.discard.mockResolvedValue(courseView(null));
    rpc.course.get.mockResolvedValue(courseView(null));
    await wrapper.get("[data-testid=update-discard]").trigger("click");
    await flushPromises();
    expect(confirm).toHaveBeenLastCalledWith(expect.objectContaining({ title: "Discard this update?", confirmLabel: "Discard update" }));
    expect(rpc.courseUpdate.get).not.toHaveBeenCalled();
    expect(rpc.courseUpdate.discard).toHaveBeenCalledWith({ courseId: COURSE_ID, expectedVersion: 5 });
    expect(wrapper.find("[data-testid=update-banner]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=read-only-notice]").exists()).toBe(true);
  });

  it("Discard on 409 VERSION_CONFLICT discards nothing, loads the course and says to check it first", async () => {
    const wrapper = await openCourse(UPDATE);
    confirm.mockResolvedValueOnce(true);
    rpc.courseUpdate.discard.mockRejectedValueOnce(conflict());
    rpc.course.get.mockResolvedValue(courseView({ ...UPDATE, version: 9 }));
    await wrapper.get("[data-testid=update-discard]").trigger("click");
    await flushPromises();
    expect(toasts.add).toHaveBeenCalledWith(expect.objectContaining({ title: "This update changed in another tab. Check it, then discard again." }));
    expect(wrapper.find("[data-testid=update-banner]").exists()).toBe(true);
    // Pressing again sends the version the page just loaded.
    confirm.mockResolvedValueOnce(true);
    rpc.courseUpdate.discard.mockResolvedValue(courseView(null));
    await wrapper.get("[data-testid=update-discard]").trigger("click");
    await flushPromises();
    expect(rpc.courseUpdate.discard).toHaveBeenLastCalledWith({ courseId: COURSE_ID, expectedVersion: 9 });
  });

  it("an unpublished course with an update shows Publish again, which sends the live version", async () => {
    rpc.course.get.mockResolvedValue({ ...courseView(UPDATE), status: "unpublished" });
    const wrapper = await mountSuspended(CoursePage, { route: `/author/courses/${COURSE_ID}` });
    await flushPromises();
    rpc.course.publish.mockResolvedValue({ ...courseView(UPDATE), status: "published" });
    await pressMore({ wrapper, testId: "publish-again" });
    expect(rpc.course.publish).toHaveBeenCalledWith({ id: COURSE_ID, expectedVersion: 2 });
  });

  it("Discard on an update that is already gone says so and loads the course", async () => {
    const wrapper = await openCourse(UPDATE);
    confirm.mockResolvedValueOnce(true);
    rpc.courseUpdate.discard.mockRejectedValue(new ORPCError("UPDATE_NOT_FOUND", { status: 404 }));
    rpc.course.get.mockResolvedValue(courseView(null));
    await wrapper.get("[data-testid=update-discard]").trigger("click");
    await flushPromises();
    expect(toasts.add).toHaveBeenCalledWith(expect.objectContaining({ title: "This update was already published or discarded." }));
    expect(wrapper.find("[data-testid=update-banner]").exists()).toBe(false);
  });
});

async function openReview() {
  rpc.course.get.mockResolvedValue(courseView(UPDATE));
  rpc.courseUpdate.review.mockResolvedValue(REVIEW);
  const wrapper = await mountSuspended(ReviewPage, { route: `/author/courses/${COURSE_ID}/review` });
  await flushPromises();
  return wrapper;
}

describe("an unpublished course without an update", () => {
  it("the read-only notice says unpublished", async () => {
    rpc.course.get.mockResolvedValue({ ...courseView(null), status: "unpublished" });
    const wrapper = await mountSuspended(CoursePage, { route: `/author/courses/${COURSE_ID}` });
    await flushPromises();
    expect(wrapper.get("[data-testid=read-only-notice]").text()).toContain("This course is unpublished");
  });
});

describe("Review", () => {
  it("lists what changes in plain words, the exam pool before and after, the warning and the course-file hint", async () => {
    const wrapper = await openReview();
    expect(wrapper.get("[data-testid=review-course-fields]").text()).toContain("Title");
    expect(wrapper.get("[data-testid=review-course-fields]").text()).toContain("Cover image changed");
    const lessons = wrapper.get("[data-testid=review-lessons]").text();
    expect(lessons).toContain("Joins (video)");
    expect(lessons).toContain("What is SQL? (document)");
    expect(lessons).toContain("Text changed, PDF changed / removed");
    expect(lessons).toContain("Old lesson (video)");
    expect(wrapper.get("[data-testid=review-exam-pool]").text()).toContain("40 → 42 questions");
    expect(wrapper.get("[data-testid=review-warning]").text()).toContain("3 learners are still in progress");
    expect(wrapper.get("[data-testid=review-file-hint]").text()).toContain("show as changed even when the pictures are the same");
    expect(wrapper.text()).not.toMatch(/pdfKey|coverKey|documentBody/);
  });

  it("Publish update sends the version the review described and leaves for the course", async () => {
    const wrapper = await openReview();
    rpc.courseUpdate.publish.mockResolvedValue(courseView(null));
    await wrapper.get("[data-testid=publish-update]").trigger("click");
    await flushPromises();
    expect(rpc.courseUpdate.publish).toHaveBeenCalledWith({ courseId: COURSE_ID, expectedVersion: 5 });
    expect(navigate).toHaveBeenCalledWith(`/author/courses/${COURSE_ID}`);
  });

  it("Publish update is off while the review lists problems, with the reason shown, and does not call the server", async () => {
    rpc.course.get.mockResolvedValue(courseView(UPDATE));
    rpc.courseUpdate.review.mockResolvedValue({ ...REVIEW, problems: ["EXAM_POOL_TOO_SMALL"] });
    const wrapper = await mountSuspended(ReviewPage, { route: `/author/courses/${COURSE_ID}/review` });
    await flushPromises();
    expect(wrapper.get("[data-testid=publish-update]").attributes("disabled")).toBeDefined();
    expect(wrapper.get("[data-testid=publish-update-reason]").text()).toContain("Needs fixing");
    await wrapper.get("[data-testid=publish-update]").trigger("click");
    expect(rpc.courseUpdate.publish).not.toHaveBeenCalled();
  });

  it("on 409 VERSION_CONFLICT loads the review again and asks the author to check it", async () => {
    const wrapper = await openReview();
    rpc.courseUpdate.publish.mockRejectedValue(conflict());
    rpc.courseUpdate.review.mockResolvedValue({ ...REVIEW, version: 8, examPool: { before: 40, after: 45 } });
    await wrapper.get("[data-testid=publish-update]").trigger("click");
    await flushPromises();
    expect(rpc.courseUpdate.review).toHaveBeenCalledTimes(2);
    expect(wrapper.get("[data-testid=review-stale]").text()).toContain("changed after you opened this page");
    expect(wrapper.get("[data-testid=review-exam-pool]").text()).toContain("40 → 45");
    // The next press sends the new version.
    rpc.courseUpdate.publish.mockResolvedValue(courseView(null));
    await wrapper.get("[data-testid=publish-update]").trigger("click");
    await flushPromises();
    expect(rpc.courseUpdate.publish).toHaveBeenLastCalledWith({ courseId: COURSE_ID, expectedVersion: 8 });
  });

  it("on COURSE_NOT_READY says nothing was published and lists the problems in plain words", async () => {
    const wrapper = await openReview();
    rpc.courseUpdate.publish.mockRejectedValue(new ORPCError("COURSE_NOT_READY", { status: 409, data: { problems: ["EXAM_POOL_TOO_SMALL"] } }));
    rpc.courseUpdate.review.mockResolvedValue({ ...REVIEW, problems: ["EXAM_POOL_TOO_SMALL"] });
    await wrapper.get("[data-testid=publish-update]").trigger("click");
    await flushPromises();
    expect(wrapper.get("[data-testid=review-not-ready]").text()).toContain("Not published");
    expect(wrapper.get("[data-testid=review-problems]").text()).toContain("The final exam pool needs at least twice the questions per try.");
    expect(navigate).not.toHaveBeenCalled();
  });

  it("Publish answering UPDATE_NOT_FOUND (a double press) says it was already published or discarded", async () => {
    const wrapper = await openReview();
    rpc.courseUpdate.publish.mockRejectedValue(new ORPCError("UPDATE_NOT_FOUND", { status: 404 }));
    await wrapper.get("[data-testid=publish-update]").trigger("click");
    await flushPromises();
    expect(wrapper.get("[data-testid=review-gone]").text()).toContain("This update was already published or discarded.");
    expect(wrapper.find("[data-testid=publish-update]").exists()).toBe(false);
  });

  it("opening Review for an update that is gone says so", async () => {
    rpc.course.get.mockResolvedValue(courseView(null));
    rpc.courseUpdate.review.mockRejectedValue(new ORPCError("UPDATE_NOT_FOUND", { status: 404 }));
    const wrapper = await mountSuspended(ReviewPage, { route: `/author/courses/${COURSE_ID}/review` });
    await flushPromises();
    expect(wrapper.find("[data-testid=review-gone]").exists()).toBe(true);
  });
});
