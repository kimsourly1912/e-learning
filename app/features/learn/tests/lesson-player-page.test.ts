import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import PlayerPage from "~/pages/learn/[courseId]/[lessonId].vue";

// The player serves courses that aren't published (decision 0083): one published while it was open loads again as a
// new document, so the server can send the address to the public page.

const rpc = vi.hoisted(() => ({ learn: { openLesson: vi.fn() } }));
const { reload } = vi.hoisted(() => ({ reload: vi.fn() }));
mockNuxtImport("reloadNuxtApp", () => reload);
vi.mock("#shared/utils/ad-pages", async (importOriginal) => ({ ...(await importOriginal<typeof import("#shared/utils/ad-pages")>()), needsFullLoad: () => false }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));

const COURSE_ID = "44444444-4444-4444-8444-444444444444";
const LESSON_ID = "11111111-1111-4111-8111-111111111111";
const PAGE = `/learn/${COURSE_ID}/${LESSON_ID}`;

function answer(status: "published" | "unpublished") {
  return {
    mode: "learner",
    course: { id: COURSE_ID, title: "SQL", status, examEnabled: false },
    lesson: { id: LESSON_ID, type: "document", title: "One", durationSeconds: 60, locked: false, completed: false, document: null, hasPdf: false, video: null, positionSeconds: 0 },
    sections: [],
    previousLessonId: null,
    nextLessonId: null,
    completedCount: 0,
    lessonCount: 1,
    percentDone: 0,
  };
}

describe("lesson player page", () => {
  it.each([["published", 1], ["unpublished", 0]] as const)("a %s course: loads a new document %i times", async (status, times) => {
    reload.mockClear();
    clearNuxtData();
    rpc.learn.openLesson.mockResolvedValue(answer(status));
    const wrapper = await mountSuspended(PlayerPage, { route: PAGE });
    await flushPromises();
    expect(reload).toHaveBeenCalledTimes(times);
    if (times) expect(reload).toHaveBeenCalledWith({ path: PAGE });
    wrapper.unmount();
  });
});
