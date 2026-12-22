import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import DocumentLesson from "~/features/learn/components/DocumentLesson.vue";

const rpc = vi.hoisted(() => ({ progress: { completeDocument: vi.fn() }, document: { download: vi.fn() } }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));

const props = {
  courseId: "0190a1b2-0000-7000-8000-00000000000c",
  lessonId: "11111111-1111-4111-8111-111111111111",
  document: { format: 1, nodes: [["h2", {}, "Reading"], ["p", {}, "The reading text."]] as never },
  hasPdf: false,
  completed: false,
  preview: false,
};

async function open(overrides: Partial<typeof props> = {}) {
  const wrapper = await mountSuspended(DocumentLesson, { props: { ...props, ...overrides } });
  await flushPromises();
  return wrapper;
}

describe("DocumentLesson", () => {
  it("draws the render tree and Mark as complete", async () => {
    const wrapper = await open();
    expect(wrapper.get("[data-testid=lesson-document]").text()).toContain("The reading text.");
    expect(wrapper.find("[data-testid=mark-complete]").exists()).toBe(true);
  });

  it("marks the lesson complete through the server and says so to the page", async () => {
    rpc.progress.completeDocument.mockResolvedValue({ completed: true });
    const wrapper = await open();
    await wrapper.get("[data-testid=mark-complete]").trigger("click");
    await flushPromises();
    expect(rpc.progress.completeDocument).toHaveBeenCalledWith({ lessonId: props.lessonId });
    expect(wrapper.emitted("completed")).toHaveLength(1);
  });

  it("draws no text for a locked lesson (the server sends none)", async () => {
    const wrapper = await open({ document: null as never });
    expect(wrapper.find("[data-testid=lesson-document]").exists()).toBe(false);
  });

  it("offers the PDF only when there is one, and says Done once complete", async () => {
    expect((await open()).find("[data-testid=download-pdf]").exists()).toBe(false);
    const done = await open({ hasPdf: true, completed: true });
    expect(done.find("[data-testid=download-pdf]").exists()).toBe(true);
    expect(done.find("[data-testid=document-done]").exists()).toBe(true);
    expect(done.find("[data-testid=mark-complete]").exists()).toBe(false);
  });

  it("in the author's preview saves nothing", async () => {
    const wrapper = await open({ preview: true });
    expect(wrapper.text()).toContain("saves nothing for you");
    expect(wrapper.find("[data-testid=mark-complete]").exists()).toBe(false);
  });
});
