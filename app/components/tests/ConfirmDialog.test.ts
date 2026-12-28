import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { UApp } from "#components";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import type { CourseView } from "#shared/contracts/course";
import CourseOutline from "~/features/authoring/components/CourseOutline.vue";

// Removing something asks in a UModal (ConfirmDialog through useConfirm), never with the browser's confirm box.
// CourseOutline's "Remove lesson" stands for every caller: nothing is sent until the modal's own button is pressed.

const rpc = vi.hoisted(() => ({ lesson: { remove: vi.fn() } }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));

const lesson = { id: "lesson-1", type: "video" as const, title: "Intro", durationSeconds: 300, hasPdf: false, questionCount: 0, version: 4 };
const course: CourseView = {
  id: "course-1", slug: "course", title: "Course", summary: "", description: "", categoryId: null, accessType: "free",
  status: "draft", coverUrl: null, examEnabled: true, examQuestionsPerTry: 5, examPoolSize: 0, examPoolMinimum: 10, publishProblems: [],
  publishedAt: null, version: 1, liveVersion: 1, update: null, takenDown: null, archivedAt: null,
  sections: [{ id: "section-1", title: "Basics", version: 2, lessons: [lesson] }],
};

let mounted: { unmount: () => void } | null = null;

beforeEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

afterEach(() => {
  mounted?.unmount();
  mounted = null;
  document.body.innerHTML = "";
});

async function mountOutline() {
  const Host = defineComponent({ render: () => h(UApp, null, { default: () => h(CourseOutline, { course }) }) });
  const wrapper = await mountSuspended(Host, { attachTo: document.body });
  mounted = wrapper;
  // A browser confirm box that always says yes: if the code still used it, Cancel would not stop the remove.
  const nativeConfirm = vi.fn(() => true);
  vi.stubGlobal("confirm", nativeConfirm);
  await wrapper.get("[aria-label='Remove lesson']").trigger("click");
  await flushPromises();
  const dialog = [...document.body.querySelectorAll("[role=dialog]")].at(-1) ?? null;
  return { dialog, nativeConfirm };
}

interface ButtonOptions {
  dialog: Element | null;
  label: string;
}

function button(options: ButtonOptions) {
  const { dialog, label } = options;
  return [...(dialog?.querySelectorAll("button") ?? [])].find((element) => element.textContent?.trim() === label);
}

describe("confirm before remove", () => {
  it("opens a modal naming the lesson, not the browser's confirm box", async () => {
    const { dialog, nativeConfirm } = await mountOutline();
    expect(nativeConfirm).not.toHaveBeenCalled();
    expect(dialog?.textContent).toContain("Remove this lesson?");
    expect(dialog?.textContent).toContain("\"Intro\" will be removed");
  });

  it("sends nothing on Cancel", async () => {
    const { dialog } = await mountOutline();
    button({ dialog, label: "Cancel" })?.click();
    await flushPromises();
    expect(rpc.lesson.remove).not.toHaveBeenCalled();
  });

  it("removes with the lesson's version once the modal's button is pressed", async () => {
    rpc.lesson.remove.mockResolvedValue({ ...course, sections: [{ ...course.sections[0]!, lessons: [] }] });
    const { dialog } = await mountOutline();
    expect(rpc.lesson.remove).not.toHaveBeenCalled();
    button({ dialog, label: "Remove lesson" })?.click();
    await flushPromises();
    expect(rpc.lesson.remove).toHaveBeenCalledWith({ id: "lesson-1", expectedVersion: 4 });
  });
});
