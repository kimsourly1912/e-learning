import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { ORPCError } from "@orpc/client";
import type { Editor } from "@tiptap/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent } from "vue";
import { setSignedIn } from "~/features/auth";
import LessonPage from "~/pages/author/courses/[id]/lessons/[lessonId].vue";

const rpc = vi.hoisted(() => ({ lesson: { get: vi.fn(), update: vi.fn(), previewDocument: vi.fn() }, question: { list: vi.fn() } }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));
const toast = vi.hoisted(() => ({ add: vi.fn() }));
mockNuxtImport("useToast", () => () => toast);

beforeEach(() => {
  vi.resetAllMocks();
  // These pages need an account (the signed-in middleware).
  setSignedIn(true);
});

const lesson = {
  id: "11111111-1111-4111-8111-111111111111",
  type: "document",
  title: "Reading",
  slug: "reading",
  description: "",
  durationSeconds: 600,
  version: 3,
  video: null,
  pdfUrl: null,
  documentBody: "![One](/files/lesson-images/a.png)\n\nText\n\n![Two](/files/lesson-images/b.png)\n",
};

// The real page sits inside UApp, which provides the tooltip context; here a tooltip just shows its trigger.
const TooltipStub = defineComponent({ inheritAttrs: false, render() { return this.$slots.default?.(); } });

async function open() {
  rpc.lesson.get.mockResolvedValue(lesson);
  rpc.lesson.previewDocument.mockResolvedValue({ tree: { format: 1, nodes: [] }, problems: [] });
  const wrapper = await mountSuspended(LessonPage, { ...{ route: "/author/courses/22222222-2222-4222-8222-222222222222/lessons/11111111-1111-4111-8111-111111111111" }, global: { stubs: { UTooltip: TooltipStub } } });
  await flushPromises();
  // The save reads the editor, so wait until it is drawn.
  await vi.waitFor(() => expect(wrapper.find("[data-testid=visual-editor]").exists()).toBe(true), { timeout: 5000 });
  return wrapper;
}

const ADDED = "/files/lesson-images/c.png";
const missing = (src: string) => new ORPCError("IMAGE_MISSING", { status: 409, data: { srcs: [src] } });

type Page = Awaited<ReturnType<typeof open>>;

/** Adds a picture at the end of the text, as the editor does once an upload is stored. */
async function addPicture(wrapper: Page) {
  const { editor } = wrapper.findComponent({ name: "UEditor" }).vm as unknown as { editor: Editor };
  editor.commands.insertContentAt(editor.state.doc.content.size, { type: "image", attrs: { src: ADDED, alt: "Three" } });
  await flushPromises();
}

/** Presses Save and waits for the call it made (the `count`th one). */
async function save(options: { wrapper: Page; count: number }) {
  const { wrapper, count } = options;
  await wrapper.get("form").trigger("submit");
  await vi.waitFor(() => expect(rpc.lesson.update).toHaveBeenCalledTimes(count));
  await flushPromises();
}

const hasNotice = (wrapper: Page) => wrapper.find("[data-testid=missing-images]").exists();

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

  it("names a picture added in the editor by its place in the text that was sent, with no toast", async () => {
    rpc.lesson.update.mockRejectedValue(missing(ADDED));
    const wrapper = await open();
    await addPicture(wrapper);
    await save({ wrapper, count: 1 });
    expect(rpc.lesson.update.mock.calls[0]![0].documentBody).toContain(ADDED);
    expect(wrapper.get("[data-testid=missing-images]").text()).toContain("Missing: image 3,");
    expect(toast.add).not.toHaveBeenCalled();
  });

  it("shows the toast when the refused address isn't in the text, so a save never fails without a word", async () => {
    rpc.lesson.update.mockRejectedValue(missing("/files/lesson-images/elsewhere.png"));
    const wrapper = await open();
    await wrapper.get("input[type=text]").setValue("Typed title");
    await save({ wrapper, count: 1 });
    expect(hasNotice(wrapper)).toBe(false);
    expect(toast.add).toHaveBeenCalledExactlyOnceWith({ title: expect.stringContaining("no longer stored"), color: "error" });
  });

  it("clears the notice for an added picture on the next save, and on Load the latest version", async () => {
    rpc.lesson.update.mockRejectedValueOnce(missing(ADDED));
    rpc.lesson.update.mockRejectedValueOnce(new ORPCError("VERSION_CONFLICT", { status: 409 }));
    rpc.lesson.update.mockRejectedValueOnce(missing(ADDED));
    const wrapper = await open();
    await addPicture(wrapper);
    await save({ wrapper, count: 1 });
    expect(hasNotice(wrapper)).toBe(true);
    await save({ wrapper, count: 2 });
    expect(hasNotice(wrapper)).toBe(false);

    // The version notice is still there from the second save when the third is refused for the picture.
    await save({ wrapper, count: 3 });
    expect(hasNotice(wrapper)).toBe(true);
    await wrapper.get("[data-testid=version-conflict] button").trigger("click");
    await flushPromises();
    expect(hasNotice(wrapper)).toBe(false);
  });
});
