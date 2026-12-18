import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { ORPCError } from "@orpc/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent } from "vue";
import LessonPage from "~/pages/author/courses/[id]/lessons/[lessonId].vue";

const rpc = vi.hoisted(() => ({ lesson: { get: vi.fn(), update: vi.fn(), previewDocument: vi.fn() }, question: { list: vi.fn() } }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));
const toast = vi.hoisted(() => ({ add: vi.fn() }));
mockNuxtImport("useToast", () => () => toast);

beforeEach(() => {
  vi.resetAllMocks();
});

const lesson = {
  id: "11111111-1111-4111-8111-111111111111",
  type: "document",
  title: "Reading",
  slug: "reading",
  slugLocked: false,
  description: "",
  durationSeconds: 600,
  version: 3,
  video: null,
  pdfUrl: null,
  documentBody: "![One](/files/lesson-images/a.png)\n\nText\n\n![Two](/files/lesson-images/b.png)\n",
};

// The real page sits inside UApp, which provides the tooltip context. The visual editor's toolbar has tooltips and can
// draw before a test switches to the Markdown box, so here a tooltip just shows its trigger.
const TooltipStub = defineComponent({ render() { return this.$slots.default?.(); } });

async function open() {
  rpc.lesson.get.mockResolvedValue(lesson);
  rpc.lesson.previewDocument.mockResolvedValue({ tree: { format: 1, nodes: [] }, problems: [] });
  const wrapper = await mountSuspended(LessonPage, { ...{ route: "/author/courses/22222222-2222-4222-8222-222222222222/lessons/11111111-1111-4111-8111-111111111111" }, global: { stubs: { UTooltip: TooltipStub } } });
  await flushPromises();
  // The Markdown box has no lazy part, so the save has a steady editor to read.
  await vi.waitFor(() => expect(wrapper.find("[data-testid=editor-mode-toggle]").exists()).toBe(true), { timeout: 5000 });
  await wrapper.get("[data-testid=editor-mode-toggle]").trigger("click");
  await vi.waitFor(() => expect(wrapper.find("[data-testid=markdown-text]").exists()).toBe(true));
  return wrapper;
}

describe("lesson page: a save that adds a removed image", () => {
  it("shows the message, names the image by its place, keeps the typed title and saves nothing", async () => {
    rpc.lesson.update.mockRejectedValue(new ORPCError("IMAGE_MISSING", { status: 409, data: { srcs: ["/files/lesson-images/b.png"] } }));
    const wrapper = await open();
    expect(wrapper.find("[data-testid=missing-images]").exists()).toBe(false);

    const title = wrapper.get("input[type=text]");
    await title.setValue("Typed title");
    await wrapper.get("form").trigger("submit");
    await flushPromises();

    const alert = wrapper.get("[data-testid=missing-images]");
    expect(alert.text()).toContain("no longer stored");
    expect(alert.text()).toContain("upload it again");
    expect(alert.text()).toContain("image 2");
    expect(alert.text()).not.toContain("image 1");
    expect(rpc.lesson.update).toHaveBeenCalledTimes(1);
    // The author's edits stay: the page did not reload the lesson.
    expect((wrapper.get("input[type=text]").element as HTMLInputElement).value).toBe("Typed title");
    expect(rpc.lesson.get).toHaveBeenCalledTimes(1);
    // The notice says it once: no toast repeats it.
    expect(toast.add).not.toHaveBeenCalled();
  });

  it("clears the notice on the next save", async () => {
    rpc.lesson.update.mockRejectedValueOnce(new ORPCError("IMAGE_MISSING", { status: 409, data: { srcs: ["/files/lesson-images/b.png"] } }));
    rpc.lesson.update.mockResolvedValueOnce({ ...lesson, version: 4 });
    const wrapper = await open();
    await wrapper.get("input[type=text]").setValue("Typed title");
    await wrapper.get("form").trigger("submit");
    await flushPromises();
    expect(wrapper.find("[data-testid=missing-images]").exists()).toBe(true);
    await wrapper.get("input[type=text]").setValue("Typed again");
    await wrapper.get("form").trigger("submit");
    await flushPromises();
    expect(wrapper.find("[data-testid=missing-images]").exists()).toBe(false);
  });
});
