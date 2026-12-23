import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { ORPCError } from "@orpc/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setSignedIn } from "~/features/auth";
import CoursePage from "~/pages/author/courses/[id]/index.vue";
import CourseExamSettings from "~/features/authoring/components/CourseExamSettings.vue";
import CoverPanel from "~/features/authoring/components/CoverPanel.vue";

// The course editor after a 409 from something other than the details save: another tab moved the course on. What the
// author typed stays until they choose the latest version, and no change is sent again by itself. And while a save is on
// its way, nothing can be typed that its answer would overwrite. Save, the cover and the exam switch all send the version
// the page holds, so only one of them runs at a time.

const rpc = vi.hoisted(() => ({
  course: { get: vi.fn(), update: vi.fn(), uploadCover: vi.fn(), removeCover: vi.fn(), publish: vi.fn() },
  category: { list: vi.fn() },
}));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));
const confirm = vi.hoisted(() => vi.fn());
vi.mock("~/utils/confirm", () => ({ useConfirm: () => confirm }));
const toast = vi.hoisted(() => ({ add: vi.fn() }));
mockNuxtImport("useToast", () => () => toast);

const COURSE_ID = "11111111-1111-4111-8111-111111111111";

function courseView(changes: Record<string, unknown> = {}) {
  return {
    id: COURSE_ID, slug: "intro", title: "Intro", summary: "", description: "", categoryId: null, accessType: "free",
    status: "draft", coverUrl: "/files/covers/a.png", examEnabled: true, examQuestionsPerTry: 20, examPoolSize: 0, examPoolMinimum: 40,
    publishProblems: [], publishedAt: null, version: 1, liveVersion: 1, hasUpdate: false, update: null, takenDown: null, sections: [],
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

/** A picture that comes out of the picture editor, which may have been open for a while. */
async function finishCrop() {
  wrapper.findAllComponents(CoverPanel)[0]!.vm.$emit("pick", new File(["x"], "cover.png", { type: "image/png" }));
  await flushPromises();
}

/** Types a summary, then picks a cover that the server refuses with 409. */
async function typeThenRefusedCover() {
  await summaryBox().setValue("Typed here");
  rpc.course.uploadCover.mockRejectedValueOnce(conflict());
  await finishCrop();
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

  it.each([
    { answer: "the answer", refused: false },
    { answer: "a refused save", refused: true },
  ])("turns \"Questions per try\" off too, though it is outside the form, and on again after $answer", async ({ refused }) => {
    const perTry = () => {
      const label = wrapper.findAll("label").find((item) => item.text() === "Questions per try")!;
      return wrapper.get<HTMLInputElement>(`#${label.attributes("for")}`).element;
    };
    const answer = Promise.withResolvers<unknown>();
    rpc.course.update.mockReturnValueOnce(answer.promise);
    await summaryBox().setValue("Typed here");
    expect(perTry().disabled).toBe(false);
    await saveDetails();
    expect(perTry().disabled).toBe(true);
    if (refused) answer.reject(new ORPCError("INTERNAL_SERVER_ERROR", { status: 500 }));
    else answer.resolve(courseView({ summary: "Typed here", version: 2, liveVersion: 2 }));
    await flushPromises();
    expect(perTry().disabled).toBe(false);
  });
});

describe("one of save, cover and exam switch at a time", () => {
  const SAVE = "[data-testid=details-save]";
  const EXAM = "[data-testid=exam-switch]";
  const COVER = ["[data-opener=pick] button", "[data-testid=cover-edit]", "[data-testid=cover-remove]"];
  const isOff = (selector: string) => wrapper.get(selector).attributes("disabled") !== undefined;
  const typed = { summary: "Typed here" };
  /** The course after `version - 1` changes of this tab. */
  const answerOf = (version: number, changes: Record<string, unknown> = {}) => courseView({ version, liveVersion: version, ...changes });

  /** Asks for the switch's change even while the switch is off, as a press that was already on its way would. */
  async function switchExam(enabled: boolean) {
    wrapper.getComponent(CourseExamSettings).vm.$emit("switch", enabled);
    await flushPromises();
  }

  async function pressRemove() {
    wrapper.findAllComponents(CoverPanel)[0]!.vm.$emit("remove");
    await flushPromises();
  }

  function expectTypedAndUnsaved() {
    expect(summaryBox().element.value).toBe("Typed here");
    expect(wrapper.get("[data-testid=save-actions]").text()).toContain("Unsaved changes");
    expect(conflictShown()).toBe(false);
  }

  it("a save during a cover upload sends nothing and says why; after it, the save sends the new version", async () => {
    const answer = Promise.withResolvers<unknown>();
    rpc.course.uploadCover.mockReturnValueOnce(answer.promise);
    await summaryBox().setValue("Typed here");
    expect(isOff(SAVE)).toBe(false);
    await finishCrop();
    expect([SAVE, EXAM, ...COVER].map(isOff)).toEqual([true, true, true, true, true]);
    // The words are typed on: only a save turns the fields off.
    expect(summaryBox().element.disabled).toBe(false);

    await saveDetails();
    expect(rpc.course.update).not.toHaveBeenCalled();
    expect(toast.add).toHaveBeenCalledExactlyOnceWith({ title: "Wait for the cover to finish, then save." });
    expectTypedAndUnsaved();

    answer.resolve(answerOf(2, { coverUrl: "/files/covers/b.png" }));
    await flushPromises();
    expect([SAVE, EXAM, ...COVER].map(isOff)).toEqual([false, false, false, false, false]);
    expectTypedAndUnsaved();
    rpc.course.update.mockResolvedValueOnce(answerOf(3, typed));
    await saveDetails();
    expect(rpc.course.update).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ expectedVersion: 2, ...typed }));
  });

  it("a save while the cover is being removed sends nothing either", async () => {
    confirm.mockResolvedValueOnce(true);
    rpc.course.removeCover.mockReturnValueOnce(new Promise(() => {}));
    await summaryBox().setValue("Typed here");
    await pressRemove();
    expect(rpc.course.removeCover).toHaveBeenCalledExactlyOnceWith({ id: COURSE_ID, expectedVersion: 1 });
    expect(isOff(SAVE)).toBe(true);
    await saveDetails();
    expect(rpc.course.update).not.toHaveBeenCalled();
    expect(toast.add).toHaveBeenCalledExactlyOnceWith({ title: "Wait for the cover to finish, then save." });
    expectTypedAndUnsaved();
  });

  it("a crop finished during a save sends nothing and says why; after it, the cover sends the new version", async () => {
    const answer = Promise.withResolvers<unknown>();
    rpc.course.update.mockReturnValueOnce(answer.promise);
    await summaryBox().setValue("Typed here");
    await saveDetails();
    expect(COVER.map(isOff)).toEqual([true, true, true]);
    await finishCrop();
    expect(rpc.course.uploadCover).not.toHaveBeenCalled();
    expect(toast.add).toHaveBeenCalledExactlyOnceWith({ title: "Wait for the save to finish, then choose the cover again." });

    answer.resolve(answerOf(2, typed));
    await flushPromises();
    expect(COVER.map(isOff)).toEqual([false, false, false]);
    rpc.course.uploadCover.mockResolvedValueOnce(answerOf(3, typed));
    await finishCrop();
    expect(rpc.course.uploadCover).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ expectedVersion: 2 }));
  });

  it("Remove cover checks again after its question: a save started meanwhile goes first", async () => {
    const question = Promise.withResolvers<boolean>();
    confirm.mockReturnValueOnce(question.promise);
    await pressRemove();
    rpc.course.update.mockReturnValueOnce(new Promise(() => {}));
    await summaryBox().setValue("Typed here");
    await saveDetails();
    expect(rpc.course.update).toHaveBeenCalledTimes(1);

    question.resolve(true);
    await flushPromises();
    expect(rpc.course.removeCover).not.toHaveBeenCalled();
    expect(toast.add).toHaveBeenCalledExactlyOnceWith({ title: "Wait for the save to finish, then remove the cover." });
    // Pressed during the save, it doesn't even ask.
    await pressRemove();
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it("the exam switch during a save sends nothing and says why; after it, the switch sends the new version", async () => {
    const answer = Promise.withResolvers<unknown>();
    rpc.course.update.mockReturnValueOnce(answer.promise);
    await summaryBox().setValue("Typed here");
    await saveDetails();
    expect(isOff(EXAM)).toBe(true);
    await switchExam(false);
    expect(rpc.course.update).toHaveBeenCalledTimes(1);
    expect(toast.add).toHaveBeenCalledExactlyOnceWith({ title: "Wait for the save to finish, then switch the exam." });

    answer.resolve(answerOf(2, typed));
    await flushPromises();
    expect(isOff(EXAM)).toBe(false);
    rpc.course.update.mockResolvedValueOnce(answerOf(3, { ...typed, examEnabled: false }));
    await switchExam(false);
    expect(rpc.course.update).toHaveBeenCalledTimes(2);
    expect(rpc.course.update).toHaveBeenLastCalledWith(expect.objectContaining({ expectedVersion: 2, examEnabled: false }));
  });

  it("a save during the exam switch sends nothing and says why; after it, the save sends the new version", async () => {
    const answer = Promise.withResolvers<unknown>();
    rpc.course.update.mockReturnValueOnce(answer.promise);
    await summaryBox().setValue("Typed here");
    await switchExam(false);
    expect([SAVE, ...COVER].map(isOff)).toEqual([true, true, true, true]);
    await saveDetails();
    expect(rpc.course.update).toHaveBeenCalledTimes(1);
    expect(toast.add).toHaveBeenCalledExactlyOnceWith({ title: "Wait for the exam switch to finish, then save." });
    expectTypedAndUnsaved();

    answer.resolve(answerOf(2, { examEnabled: false }));
    await flushPromises();
    expect(isOff(SAVE)).toBe(false);
    expectTypedAndUnsaved();
    rpc.course.update.mockResolvedValueOnce(answerOf(3, { ...typed, examEnabled: false }));
    await saveDetails();
    expect(rpc.course.update).toHaveBeenCalledTimes(2);
    expect(rpc.course.update).toHaveBeenLastCalledWith(expect.objectContaining({ expectedVersion: 2, ...typed }));
  });

  it("a refused change lets the next one through", async () => {
    rpc.course.uploadCover.mockRejectedValueOnce(new ORPCError("INTERNAL_SERVER_ERROR", { status: 500 }));
    await summaryBox().setValue("Typed here");
    await finishCrop();
    expect(isOff(SAVE)).toBe(false);
    rpc.course.update.mockResolvedValueOnce(answerOf(2, typed));
    await saveDetails();
    expect(rpc.course.update).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ expectedVersion: 1, ...typed }));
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
