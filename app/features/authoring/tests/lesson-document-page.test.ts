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

const LESSON_ID = "11111111-1111-4111-8111-111111111111";
const lesson = {
  id: LESSON_ID,
  type: "document",
  title: "Reading",
  slug: "reading",
  slugLocked: false,
  description: "",
  durationSeconds: 600,
  version: 3,
  video: null,
  pdfUrl: null,
  documentBody: "## Hello\n",
};

beforeEach(() => {
  vi.resetAllMocks();
  rpc.lesson.get.mockResolvedValue(lesson);
  rpc.lesson.previewDocument.mockResolvedValue({ tree: { format: 1, nodes: [] }, problems: [] });
});

// The real page sits inside UApp, which provides the tooltip context. The visual editor's toolbar has tooltips and can
// draw before a test switches to the Markdown box, so here a tooltip just shows its trigger.
const TooltipStub = defineComponent({ inheritAttrs: false, render() { return this.$slots.default?.(); } });

async function open(view: object = lesson) {
  rpc.lesson.get.mockResolvedValue(view);
  const wrapper = await mountSuspended(LessonPage, { ...{ route: `/author/courses/22222222-2222-4222-8222-222222222222/lessons/${LESSON_ID}` }, global: { stubs: { UTooltip: TooltipStub } } });
  await flushPromises();
  // The page opens the visual editor; these tests drive the Markdown box.
  if (view === lesson || (view as { type?: string }).type !== "video") {
    await vi.waitFor(() => expect(wrapper.find("[data-testid=editor-mode-toggle]").exists()).toBe(true), { timeout: 5000 });
    await wrapper.get("[data-testid=editor-mode-toggle]").trigger("click");
    await flushPromises();
  }
  return wrapper;
}

async function submit(wrapper: Awaited<ReturnType<typeof open>>) {
  await wrapper.get("form").trigger("submit");
  await flushPromises();
}

describe("lesson page: a document", () => {
  it("fills the slug, description and Markdown from the lesson", async () => {
    const wrapper = await open({ ...lesson, description: "About this lesson" });
    expect((wrapper.get("[data-testid=lesson-slug]").element as HTMLInputElement).value).toBe("reading");
    expect((wrapper.get("[data-testid=lesson-description]").element as HTMLTextAreaElement).value).toBe("About this lesson");
    expect((wrapper.get("[data-testid=markdown-text]").element as HTMLTextAreaElement).value).toBe("## Hello\n");
    expect(wrapper.text()).toContain("17 / 160");
  });

  it("locks the slug with the reason once the course was published", async () => {
    const wrapper = await open({ ...lesson, slugLocked: true });
    expect((wrapper.get("[data-testid=lesson-slug]").element as HTMLInputElement).disabled).toBe(true);
    expect(wrapper.text()).toContain("can't change after the course was first published");
  });

  it("saves the slug, description and Markdown with the version it loaded", async () => {
    rpc.lesson.update.mockResolvedValue({ ...lesson, version: 4, slug: "new-slug" });
    const wrapper = await open();
    await wrapper.get("[data-testid=lesson-slug]").setValue("new-slug");
    await wrapper.get("[data-testid=lesson-description]").setValue("Short text");
    await wrapper.get("[data-testid=markdown-text]").setValue("# Changed\n");
    await submit(wrapper);
    expect(rpc.lesson.update).toHaveBeenCalledWith({
      id: LESSON_ID,
      expectedVersion: 3,
      title: "Reading",
      durationSeconds: 600,
      slug: "new-slug",
      description: "Short text",
      documentBody: "# Changed\n",
    });
    expect(toast.add).toHaveBeenCalledWith({ title: "Lesson saved" });
  });

  it("locks the Markdown box and the fields while a save is on its way, so nothing typed then is lost", async () => {
    let answer: (view: object) => void = () => {};
    rpc.lesson.update.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const wrapper = await open();
    await wrapper.get("[data-testid=markdown-text]").setValue("# Sent\n");
    await wrapper.get("form").trigger("submit");
    await flushPromises();
    expect(rpc.lesson.update).toHaveBeenCalledTimes(1);
    expect(wrapper.get("[data-testid=markdown-text]").attributes("disabled")).toBeDefined();
    expect(wrapper.get("[data-testid=lesson-description]").attributes("disabled")).toBeDefined();

    answer({ ...lesson, version: 4, documentBody: "# Sent\n" });
    await flushPromises();
    expect(wrapper.get("[data-testid=markdown-text]").attributes("disabled")).toBeUndefined();
    expect((wrapper.get("[data-testid=markdown-text]").element as HTMLTextAreaElement).value).toBe("# Sent\n");
  });

  it("saves on Ctrl+S, also while the author is typing in the text", async () => {
    rpc.lesson.update.mockResolvedValue({ ...lesson, version: 4, documentBody: "# Typed\n" });
    const wrapper = await open();
    const text = wrapper.get("[data-testid=markdown-text]");
    await text.setValue("# Typed\n");
    const press = new KeyboardEvent("keydown", { key: "s", ctrlKey: true, bubbles: true, cancelable: true });
    (text.element as HTMLTextAreaElement).focus();
    document.dispatchEvent(press);
    await flushPromises();
    await vi.waitFor(() => expect(rpc.lesson.update).toHaveBeenCalledWith(expect.objectContaining({ documentBody: "# Typed\n" })));
    // The browser's own "save page" doesn't open.
    expect(press.defaultPrevented).toBe(true);
  });

  it("opens the hidden settings panel when the form refuses a field in it", async () => {
    const wrapper = await open();
    await wrapper.get("[data-testid=lesson-slug]").setValue("Not A Slug");
    await wrapper.get("[data-testid=settings-toggle]").trigger("click");
    expect(wrapper.find("[data-testid=lesson-settings]").exists()).toBe(false);
    await submit(wrapper);
    expect(rpc.lesson.update).not.toHaveBeenCalled();
    expect(wrapper.get("[data-testid=lesson-settings]").text()).toContain("Use lower-case letters, numbers and single hyphens");
  });

  it("on a narrow screen shows the fields in a dialog from the header, and opens it when a field there is refused", async () => {
    const narrow = vi.spyOn(window, "matchMedia").mockImplementation((query: string) => ({
      matches: false, media: query, onchange: null, addListener: vi.fn(), removeListener: vi.fn(),
      addEventListener: vi.fn(), removeEventListener: vi.fn(), dispatchEvent: vi.fn(),
    }));
    const dialogInput = (id: string) => document.querySelector<HTMLInputElement>(`[data-testid=lesson-settings-dialog] [data-testid=${id}]`);
    try {
      const wrapper = await open();
      expect(wrapper.find("[data-testid=lesson-settings]").exists()).toBe(false);
      expect(dialogInput("lesson-title")).toBeNull();

      await wrapper.get("[data-testid=settings-toggle]").trigger("click");
      await vi.waitFor(() => expect(dialogInput("lesson-slug")?.value).toBe("reading"));
      const title = dialogInput("lesson-title") as HTMLInputElement;
      title.value = "";
      title.dispatchEvent(new Event("input"));

      await wrapper.get("[data-testid=settings-toggle]").trigger("click");
      await vi.waitFor(() => expect(dialogInput("lesson-title")).toBeNull());
      await submit(wrapper);
      await vi.waitFor(() => expect(dialogInput("lesson-title")).not.toBeNull());
      expect(rpc.lesson.update).not.toHaveBeenCalled();
      wrapper.unmount();
    } finally {
      narrow.mockRestore();
    }
  });

  it("shows a slug the form rejects without calling the server", async () => {
    const wrapper = await open();
    await wrapper.get("[data-testid=lesson-slug]").setValue("Not A Slug");
    await submit(wrapper);
    expect(rpc.lesson.update).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain("Use lower-case letters, numbers and single hyphens");
  });

  it("lists every problem of a refused save, keeps the typed text and saves nothing", async () => {
    rpc.lesson.update.mockRejectedValue(new ORPCError("DOCUMENT_INVALID", {
      status: 400,
      data: { problems: [{ code: "ELEMENT_NOT_ALLOWED", element: "chart" }, { code: "LINK_NOT_ALLOWED", element: "a", detail: "//evil.example" }] },
    }));
    const wrapper = await open();
    await wrapper.get("[data-testid=markdown-text]").setValue("::chart\n::\n\n[x](//evil.example)\n");
    await submit(wrapper);
    expect(wrapper.findAll("[data-testid=document-problem]")).toHaveLength(2);
    expect(toast.add).toHaveBeenCalledWith(expect.objectContaining({ color: "error", title: expect.stringContaining("nothing was saved") }));
    expect((wrapper.get("[data-testid=markdown-text]").element as HTMLTextAreaElement).value).toBe("::chart\n::\n\n[x](//evil.example)\n");
    expect(rpc.lesson.update).toHaveBeenCalledTimes(1);
  });

  it("keeps the typed Markdown after a 409 from an older tab, and replaces it only when the author chooses", async () => {
    rpc.lesson.update.mockRejectedValue(new ORPCError("VERSION_CONFLICT", { status: 409 }));
    const wrapper = await open();
    rpc.lesson.get.mockResolvedValue({ ...lesson, version: 4, documentBody: "Newer text\n" });
    await wrapper.get("[data-testid=markdown-text]").setValue("My long edit\n");
    await submit(wrapper);
    expect(wrapper.find("[data-testid=version-conflict]").exists()).toBe(true);
    expect((wrapper.get("[data-testid=markdown-text]").element as HTMLTextAreaElement).value).toBe("My long edit\n");

    await wrapper.get("[data-testid=version-conflict] button").trigger("click");
    await flushPromises();
    // The editor restarts in visual mode on the newer text.
    await vi.waitFor(() => expect(wrapper.find("[data-testid=editor-mode-toggle]").exists()).toBe(true), { timeout: 5000 });
    await wrapper.get("[data-testid=editor-mode-toggle]").trigger("click");
    await flushPromises();
    expect((wrapper.get("[data-testid=markdown-text]").element as HTMLTextAreaElement).value).toBe("Newer text\n");
  });
});

describe("lesson page: other lesson types", () => {
  it("shows no slug, description or Markdown for a video, and sends none", async () => {
    rpc.lesson.update.mockResolvedValue({ ...lesson, type: "video", version: 4 });
    const wrapper = await open({ ...lesson, type: "video", documentBody: null, video: { source: "youtube", ref: "dQw4w9WgXcQ" } });
    expect(wrapper.find("[data-testid=lesson-slug]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=markdown-editor]").exists()).toBe(false);
    await submit(wrapper);
    expect(rpc.lesson.update).toHaveBeenCalledWith({ id: LESSON_ID, expectedVersion: 3, title: "Reading", durationSeconds: 600, video: { source: "youtube", ref: "dQw4w9WgXcQ" } });
  });
});
