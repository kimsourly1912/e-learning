import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { ORPCError } from "@orpc/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent } from "vue";
import { LessonFileTools } from "~/features/authoring";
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
const TooltipStub = defineComponent({ render() { return this.$slots.default?.(); } });

async function open(view: object = lesson) {
  rpc.lesson.get.mockResolvedValue(view);
  const wrapper = await mountSuspended(LessonPage, { ...{ route: `/author/courses/22222222-2222-4222-8222-222222222222/lessons/${LESSON_ID}` }, global: { stubs: { UTooltip: TooltipStub } } });
  await flushPromises();
  // The page opens the visual editor; these tests drive the Markdown box.
  if (view === lesson || (view as { type?: string }).type !== "video") {
    await vi.waitFor(() => expect(wrapper.find("[data-testid=editor-mode-toggle]").exists()).toBe(true));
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
    await vi.waitFor(() => expect(wrapper.find("[data-testid=editor-mode-toggle]").exists()).toBe(true));
    await wrapper.get("[data-testid=editor-mode-toggle]").trigger("click");
    await flushPromises();
    expect((wrapper.get("[data-testid=markdown-text]").element as HTMLTextAreaElement).value).toBe("Newer text\n");
  });
});

// Import .md (M18): the file's values load unsaved, and Save is the normal save. The review itself is LessonFileTools.test.ts.
describe("lesson page: Import .md", () => {
  async function importFile(wrapper: Awaited<ReturnType<typeof open>>, frontMatter: object, body: string) {
    wrapper.findComponent(LessonFileTools).vm.$emit("load", { frontMatter: { format: "lesson/v1", ...frontMatter }, body });
    await flushPromises();
  }

  it("fills the form without saving, then Save sends the body only, with the file's version", async () => {
    rpc.lesson.update.mockResolvedValue({ ...lesson, version: 6, title: "Imported", documentBody: "## Imported\n" });
    const wrapper = await open();
    await importFile(wrapper, { title: "Imported", slug: "imported", description: "From a file", minutes: 5, version: 3 }, "## Imported\n");
    expect(rpc.lesson.update).not.toHaveBeenCalled();
    expect((wrapper.get("[data-testid=lesson-slug]").element as HTMLInputElement).value).toBe("imported");
    expect((wrapper.get("[data-testid=markdown-text]").element as HTMLTextAreaElement).value).toBe("## Imported\n");
    await submit(wrapper);
    expect(rpc.lesson.update).toHaveBeenCalledWith({
      id: LESSON_ID,
      expectedVersion: 3,
      title: "Imported",
      durationSeconds: 300,
      slug: "imported",
      description: "From a file",
      documentBody: "## Imported\n",
    });
  });

  it("saves a file made from an older version with that version, so the 409 offers the latest", async () => {
    rpc.lesson.update.mockRejectedValue(new ORPCError("VERSION_CONFLICT", { status: 409 }));
    rpc.lesson.get.mockResolvedValue({ ...lesson, version: 5 });
    const wrapper = await open({ ...lesson, version: 5 });
    await importFile(wrapper, { title: "Reading", version: 2 }, "## Older\n");
    await submit(wrapper);
    expect(rpc.lesson.update).toHaveBeenCalledWith(expect.objectContaining({ expectedVersion: 2, documentBody: "## Older\n" }));
    expect(wrapper.find("[data-testid=version-conflict]").exists()).toBe(true);
    expect(wrapper.text()).toContain("Load the latest version");
  });

  it("saves a file newer than the page against the page's version, so older kept fields can't overwrite newer ones", async () => {
    rpc.lesson.update.mockRejectedValue(new ORPCError("VERSION_CONFLICT", { status: 409 }));
    const wrapper = await open();
    await importFile(wrapper, { title: "Reading", version: 7 }, "## Newer\n");
    await submit(wrapper);
    expect(rpc.lesson.update).toHaveBeenCalledWith(expect.objectContaining({ expectedVersion: 3, documentBody: "## Newer\n" }));
    expect(wrapper.find("[data-testid=version-conflict]").exists()).toBe(true);
  });

  it("turns Import off while a save is on its way and loads nothing then", async () => {
    let finish: (value: unknown) => void = () => {};
    rpc.lesson.update.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const wrapper = await open();
    await wrapper.get("[data-testid=markdown-text]").setValue("## Typed\n");
    await wrapper.get("form").trigger("submit");
    await flushPromises();
    expect(wrapper.findComponent(LessonFileTools).props("disabled")).toBe(true);
    await importFile(wrapper, { title: "From the file", slug: "from-the-file" }, "## From the file\n");
    expect((wrapper.get("[data-testid=lesson-slug]").element as HTMLInputElement).value).toBe("reading");
    finish({ ...lesson, version: 4, documentBody: "## Typed\n" });
    await flushPromises();
    expect(wrapper.findComponent(LessonFileTools).props("disabled")).toBe(false);
  });

  it("saves a file with no version against the version the page loaded", async () => {
    rpc.lesson.update.mockResolvedValue({ ...lesson, version: 4 });
    const wrapper = await open();
    await importFile(wrapper, { title: "Reading" }, "## Replaced\n");
    await submit(wrapper);
    expect(rpc.lesson.update).toHaveBeenCalledWith(expect.objectContaining({ expectedVersion: 3, slug: "reading", description: "", durationSeconds: 600 }));
  });

  it("keeps the lesson's own seconds when the file's minutes are the ones it exported", async () => {
    rpc.lesson.update.mockResolvedValue({ ...lesson, version: 4 });
    const wrapper = await open({ ...lesson, durationSeconds: 90 });
    await importFile(wrapper, { title: "Reading", minutes: 2 }, "## Changed\n");
    await submit(wrapper);
    expect(rpc.lesson.update).toHaveBeenCalledWith(expect.objectContaining({ durationSeconds: 90 }));
  });

  it("sends nothing when the file is the lesson as it was exported", async () => {
    const wrapper = await open();
    await importFile(wrapper, { title: "Reading", slug: "reading", description: "", minutes: 10, version: 3 }, "## Hello\n");
    await submit(wrapper);
    expect(rpc.lesson.update).not.toHaveBeenCalled();
    expect(toast.add).toHaveBeenCalledWith({ title: "No changes to save" });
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
