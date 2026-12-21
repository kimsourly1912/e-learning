import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { ORPCError } from "@orpc/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent } from "vue";
import { setSignedIn } from "~/features/auth";
import type { Editor } from "@tiptap/core";
import { LessonFileTools } from "~/features/authoring";
import LessonPage from "~/pages/author/courses/[id]/lessons/[lessonId].vue";

const rpc = vi.hoisted(() => ({ lesson: { get: vi.fn(), update: vi.fn(), previewDocument: vi.fn() }, course: { get: vi.fn() }, question: { list: vi.fn() }, courseUpdate: { discard: vi.fn() } }));
const confirm = vi.hoisted(() => vi.fn());
vi.mock("~/utils/confirm", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/confirm")>()), useConfirm: () => confirm }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));
const toast = vi.hoisted(() => ({ add: vi.fn() }));
mockNuxtImport("useToast", () => () => toast);

const LESSON_ID = "11111111-1111-4111-8111-111111111111";
const lesson = {
  id: LESSON_ID,
  type: "document",
  title: "Reading",
  slug: "reading",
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
  rpc.course.get.mockResolvedValue({ status: "draft" });
  rpc.lesson.previewDocument.mockResolvedValue({ tree: { format: 1, nodes: [] }, problems: [] });
});

// The real page sits inside UApp, which provides the tooltip context; here a tooltip just shows its trigger.
const TooltipStub = defineComponent({ inheritAttrs: false, render() { return this.$slots.default?.(); } });

async function open(view: object = lesson) {
  // The page needs an account (the signed-in middleware).
  setSignedIn(true);
  rpc.lesson.get.mockResolvedValue(view);
  const wrapper = await mountSuspended(LessonPage, { ...{ route: `/author/courses/22222222-2222-4222-8222-222222222222/lessons/${LESSON_ID}` }, global: { stubs: { UTooltip: TooltipStub } } });
  await flushPromises();
  return wrapper;
}


/** The TipTap editor of the lesson's text, once it is drawn. */
async function tiptapOf(wrapper: Awaited<ReturnType<typeof open>>) {
  let editor: Editor | undefined;
  await vi.waitFor(() => {
    editor = (wrapper.findComponent({ name: "UEditor" }).vm as unknown as { editor?: Editor } | undefined)?.editor;
    expect(editor).toBeDefined();
  }, { timeout: 5000 });
  return editor as Editor;
}

/** Replaces the lesson's text in the editor, as an author typing it would. */
async function write(wrapper: Awaited<ReturnType<typeof open>>, html: string) {
  const editor = await tiptapOf(wrapper);
  editor.commands.setContent(html);
  await flushPromises();
  return editor;
}

async function submit(wrapper: Awaited<ReturnType<typeof open>>) {
  await wrapper.get("form").trigger("submit");
  await flushPromises();
}

describe("lesson page: a document", () => {
  it("asks for the course and the lesson at once, and shows the placeholder until both are here", async () => {
    const course = Promise.withResolvers<object>();
    rpc.course.get.mockReturnValue(course.promise);
    const wrapper = await open();
    expect(rpc.lesson.get).toHaveBeenCalledTimes(1);
    expect(wrapper.find("[data-testid=lesson-editor-loading]").exists()).toBe(true);
    expect(wrapper.find("[data-testid=lesson-body-editor]").exists()).toBe(false);

    course.resolve({ status: "draft" });
    await flushPromises();
    expect(wrapper.find("[data-testid=lesson-editor-loading]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=lesson-body-editor]").exists()).toBe(true);
  });

  it("fills the description and text from the lesson", async () => {
    const wrapper = await open({ ...lesson, description: "About this lesson" });
    expect((wrapper.get("[data-testid=lesson-description]").element as HTMLTextAreaElement).value).toBe("About this lesson");
    expect((await tiptapOf(wrapper)).getJSON().content?.[0]).toMatchObject({ type: "heading", attrs: { level: 2 } });
    expect(wrapper.text()).toContain("17 / 160");
  });

  it("has no slug field, only the Address to copy (decision 0054)", async () => {
    const wrapper = await open();
    expect(wrapper.find("[data-testid=lesson-slug]").exists()).toBe(false);
    expect(wrapper.text()).not.toMatch(/slug/i);
    await vi.waitFor(() => expect(wrapper.find("[data-testid=author-address]").exists()).toBe(true));
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    await wrapper.get("[data-testid=author-address-copy]").trigger("click");
    expect(writeText).toHaveBeenCalledWith(expect.stringContaining(`/learn/22222222-2222-4222-8222-222222222222/${LESSON_ID}`));
  });

  it("says a draft course's document address goes live at publish, with no Open", async () => {
    const wrapper = await open();
    await vi.waitFor(() => expect(wrapper.find("[data-testid=author-address]").exists()).toBe(true));
    expect(wrapper.get("[data-testid=author-address-note]").text()).toContain("goes live when you publish the course");
    expect(wrapper.find("[data-testid=author-address-open]").exists()).toBe(false);
  });

  it("opens the public address once the course is published", async () => {
    rpc.course.get.mockResolvedValue({ status: "published", update: { id: "u-1", version: 5, baseVersion: 2, createdAt: 1, updatedAt: 2 } });
    const wrapper = await open();
    await vi.waitFor(() => expect(wrapper.find("[data-testid=author-address-open]").exists()).toBe(true));
    expect(wrapper.get("[data-testid=author-address-open]").attributes("href")).toBe(`/courses/22222222-2222-4222-8222-222222222222/${LESSON_ID}`);
    expect(wrapper.find("[data-testid=author-address-note]").exists()).toBe(false);
  });

  it("shows no Address, and still works, when the course status can't be read", async () => {
    rpc.course.get.mockRejectedValue(new Error("offline"));
    const wrapper = await open();
    expect(wrapper.find("[data-testid=author-address]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=lesson-title]").exists()).toBe(true);
  });

  it("saves the description and text with the version it loaded, and never a slug", async () => {
    rpc.lesson.update.mockResolvedValue({ ...lesson, version: 4, documentBody: "## Changed\n" });
    const wrapper = await open();
    await wrapper.get("[data-testid=lesson-description]").setValue("Short text");
    await write(wrapper, "<h2>Changed</h2>");
    await submit(wrapper);
    await vi.waitFor(() => expect(rpc.lesson.update).toHaveBeenCalledWith({
      id: LESSON_ID,
      expectedVersion: 3,
      title: "Reading",
      durationSeconds: 600,
      description: "Short text",
      documentBody: "## Changed\n",
    }));
    await vi.waitFor(() => expect(toast.add).toHaveBeenCalledWith({ title: "Lesson saved" }));
  });

  it("locks the fields while a save is on its way, and keeps the text", async () => {
    let answer: (view: object) => void = () => {};
    rpc.lesson.update.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const wrapper = await open();
    const editor = await write(wrapper, "<h2>Sent</h2>");
    await wrapper.get("form").trigger("submit");
    await vi.waitFor(() => expect(rpc.lesson.update).toHaveBeenCalledTimes(1));
    expect(wrapper.get("[data-testid=lesson-description]").attributes("disabled")).toBeDefined();

    answer({ ...lesson, version: 4, documentBody: "## Sent\n" });
    await flushPromises();
    await vi.waitFor(() => expect(wrapper.get("[data-testid=lesson-description]").attributes("disabled")).toBeUndefined());
    expect(editor.getText().trim()).toBe("Sent");
  });

  it("saves on Ctrl+S, also while the author is typing in the text", async () => {
    rpc.lesson.update.mockResolvedValue({ ...lesson, version: 4, documentBody: "## Typed\n" });
    const wrapper = await open();
    const editor = await write(wrapper, "<h2>Typed</h2>");
    editor.commands.focus("end");
    const press = new KeyboardEvent("keydown", { key: "s", ctrlKey: true, bubbles: true, cancelable: true });
    document.dispatchEvent(press);
    await flushPromises();
    await vi.waitFor(() => expect(rpc.lesson.update).toHaveBeenCalledWith(expect.objectContaining({ documentBody: "## Typed\n" })));
    // The browser's own "save page" doesn't open.
    expect(press.defaultPrevented).toBe(true);
  });

  it("opens the hidden settings panel when the form refuses a field in it", async () => {
    const wrapper = await open();
    await wrapper.get("[data-testid=lesson-description]").setValue("d".repeat(161));
    await wrapper.get("[data-testid=settings-toggle]").trigger("click");
    expect(wrapper.find("[data-testid=lesson-settings]").exists()).toBe(false);
    await submit(wrapper);
    expect(rpc.lesson.update).not.toHaveBeenCalled();
    expect(wrapper.get("[data-testid=lesson-settings]").text()).toContain("A description has at most 160 characters");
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
      await vi.waitFor(() => expect(dialogInput("lesson-title")?.value).toBe("Reading"));
      expect(dialogInput("lesson-slug")).toBeNull();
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

  it("shows a description the form rejects without calling the server", async () => {
    const wrapper = await open();
    await wrapper.get("[data-testid=lesson-description]").setValue("d".repeat(161));
    await submit(wrapper);
    expect(rpc.lesson.update).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain("A description has at most 160 characters");
  });

  it("lists every problem of a refused save, keeps the typed text and saves nothing", async () => {
    rpc.lesson.update.mockRejectedValue(new ORPCError("DOCUMENT_INVALID", {
      status: 400,
      data: { problems: [{ code: "ELEMENT_NOT_ALLOWED", element: "chart" }, { code: "LINK_NOT_ALLOWED", element: "a", detail: "//evil.example" }] },
    }));
    const wrapper = await open();
    const editor = await write(wrapper, "<p>My text</p>");
    await submit(wrapper);
    await vi.waitFor(() => expect(wrapper.findAll("[data-testid=visual-problem]")).toHaveLength(2));
    expect(toast.add).toHaveBeenCalledWith(expect.objectContaining({ color: "error", title: expect.stringContaining("nothing was saved") }));
    expect(editor.getText()).toBe("My text");
    expect(rpc.lesson.update).toHaveBeenCalledTimes(1);
  });

  it("keeps the typed text after a 409 from an older tab, and replaces it only when the author chooses", async () => {
    rpc.lesson.update.mockRejectedValue(new ORPCError("VERSION_CONFLICT", { status: 409 }));
    const wrapper = await open();
    rpc.lesson.get.mockResolvedValue({ ...lesson, version: 4, documentBody: "Newer text\n" });
    await write(wrapper, "<p>My long edit</p>");
    await submit(wrapper);
    expect(wrapper.find("[data-testid=version-conflict]").exists()).toBe(true);
    expect((await tiptapOf(wrapper)).getText()).toBe("My long edit");

    await wrapper.get("[data-testid=version-conflict] button").trigger("click");
    await flushPromises();
    // The editor restarts on the newer text.
    await vi.waitFor(async () => expect((await tiptapOf(wrapper)).getText()).toBe("Newer text"), { timeout: 5000 });
  });

  it("previews the unsaved text as learners will see it, checked by the server", async () => {
    rpc.lesson.previewDocument.mockResolvedValue({ tree: { format: 1, nodes: [] }, problems: [{ code: "ELEMENT_NOT_ALLOWED", element: "chart" }] });
    const wrapper = await open();
    await write(wrapper, "<p>Not saved yet</p>");
    await wrapper.get("[data-testid=preview-toggle]").trigger("click");
    await vi.waitFor(() => expect(rpc.lesson.previewDocument).toHaveBeenCalledWith({ id: LESSON_ID, documentBody: "Not saved yet\n" }));
    await vi.waitFor(() => expect(document.querySelectorAll("[data-testid=lesson-preview] [data-testid=document-problem]")).toHaveLength(1));
    expect(rpc.lesson.update).not.toHaveBeenCalled();
    wrapper.unmount();
  });
});

// Import .md (M18): the file's values load unsaved, and Save is the normal save. The review itself is LessonFileTools.test.ts.
describe("lesson page: Import .md", () => {
  async function importFile(wrapper: Awaited<ReturnType<typeof open>>, frontMatter: object, body: string, replaceAnyway = false) {
    // The file goes into the editor, so it must be drawn first.
    await tiptapOf(wrapper);
    wrapper.findComponent(LessonFileTools).vm.$emit("load", { frontMatter: { format: "lesson/v1", ...frontMatter }, body, replaceAnyway });
    await flushPromises();
  }

  it("fills the form without saving, ignores the file's slug, then Save sends the body only, with the file's version", async () => {
    rpc.lesson.update.mockResolvedValue({ ...lesson, version: 6, title: "Imported", documentBody: "## Imported\n" });
    const wrapper = await open();
    await importFile(wrapper, { title: "Imported", slug: "imported", description: "From a file", minutes: 5, version: 3 }, "## Imported\n");
    expect(rpc.lesson.update).not.toHaveBeenCalled();
    expect((await tiptapOf(wrapper)).getText().trim()).toBe("Imported");
    await submit(wrapper);
    expect(rpc.lesson.update).toHaveBeenCalledWith({
      id: LESSON_ID,
      expectedVersion: 3,
      title: "Imported",
      durationSeconds: 300,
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

  it("Replace anyway loads an older file against the page's own version, and Save still gets 409 if the lesson changed after the page opened", async () => {
    rpc.lesson.update.mockRejectedValue(new ORPCError("VERSION_CONFLICT", { status: 409 }));
    rpc.lesson.get.mockResolvedValue({ ...lesson, version: 5 });
    const wrapper = await open({ ...lesson, version: 5 });
    await importFile(wrapper, { title: "Reading", version: 2 }, "## Older\n", true);
    await submit(wrapper);
    // The page's version (5), not the file's (2): the 409 is only for a change after the page opened.
    expect(rpc.lesson.update).toHaveBeenCalledWith(expect.objectContaining({ expectedVersion: 5, documentBody: "## Older\n" }));
    // The refusal is worded for a file: plain words, no version numbers.
    const conflict = wrapper.get("[data-testid=version-conflict]").text();
    expect(conflict).toContain("The lesson changed after you opened this page");
    expect(conflict).toContain("The file you loaded is still below");
    expect(conflict).not.toMatch(/version \d|VERSION_CONFLICT/);
  });

  it("words a 409 for a typed edit, not a file, when nothing was imported", async () => {
    rpc.lesson.update.mockRejectedValue(new ORPCError("VERSION_CONFLICT", { status: 409 }));
    const wrapper = await open();
    await write(wrapper, "<p>My edit</p>");
    await submit(wrapper);
    expect(wrapper.get("[data-testid=version-conflict]").text()).toContain("This lesson changed in another tab or window");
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
    await write(wrapper, "<h2>Typed</h2>");
    await wrapper.get("form").trigger("submit");
    await flushPromises();
    expect(wrapper.findComponent(LessonFileTools).props("disabled")).toBe(true);
    await importFile(wrapper, { title: "From the file", slug: "from-the-file" }, "## From the file\n");
    finish({ ...lesson, version: 4, documentBody: "## Typed\n" });
    await flushPromises();
    expect(wrapper.findComponent(LessonFileTools).props("disabled")).toBe(false);
  });

  it("saves a file with no version against the version the page loaded", async () => {
    rpc.lesson.update.mockResolvedValue({ ...lesson, version: 4 });
    const wrapper = await open();
    await importFile(wrapper, { title: "Reading" }, "## Replaced\n");
    await submit(wrapper);
    expect(rpc.lesson.update).toHaveBeenCalledWith(expect.objectContaining({ expectedVersion: 3, description: "", durationSeconds: 600 }));
    expect(rpc.lesson.update.mock.calls[0]![0]).not.toHaveProperty("slug");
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
    expect(wrapper.find("[data-testid=lesson-body-editor]").exists()).toBe(false);
    await submit(wrapper);
    expect(rpc.lesson.update).toHaveBeenCalledWith({ id: LESSON_ID, expectedVersion: 3, title: "Reading", durationSeconds: 600, video: { source: "youtube", ref: "dQw4w9WgXcQ" } });
  });
});

describe("lesson page: a course that has left draft (M23)", () => {
  const UPDATE = { id: "u-1", version: 5, baseVersion: 2, createdAt: 1, updatedAt: 2 };

  it("without an open update shows a way back to the course, not an editor whose saves would be refused", async () => {
    rpc.course.get.mockResolvedValue({ status: "published", update: null });
    const wrapper = await open();
    expect(wrapper.get("[data-testid=lesson-needs-update]").text()).toContain("Start an update");
    expect(wrapper.find("[data-testid=lesson-title]").exists()).toBe(false);
    expect(wrapper.findComponent({ name: "UEditor" }).exists()).toBe(false);
  });

  it("with an open update opens the editor under the update banner", async () => {
    rpc.course.get.mockResolvedValue({ status: "published", update: UPDATE });
    const wrapper = await open();
    expect(wrapper.find("[data-testid=update-banner]").exists()).toBe(true);
    expect(wrapper.find("[data-testid=lesson-needs-update]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=lesson-title]").exists()).toBe(true);
  });
});

describe("a lesson of a published course without an update", () => {
  it("shows the live content read-only under the Start an update notice, with no editor", async () => {
    rpc.course.get.mockResolvedValue({ status: "published", update: null });
    const wrapper = await open();
    expect(wrapper.get("[data-testid=lesson-needs-update]").text()).toContain("This course is published");
    const view = wrapper.get("[data-testid=lesson-read-only]");
    expect(view.text()).toContain("Reading");
    expect(rpc.lesson.previewDocument).toHaveBeenCalledWith({ id: LESSON_ID, documentBody: "## Hello\n" });
    expect(wrapper.findComponent({ name: "UEditor" }).exists()).toBe(false);
  });
});

describe("lesson page: Discard after the author's own save", () => {
  it("sends the update version the save produced, so it is not taken for another tab's change", async () => {
    const update = { id: "u-1", version: 5, baseVersion: 2, createdAt: 1, updatedAt: 2 };
    rpc.course.get.mockResolvedValue({ status: "published", update });
    rpc.lesson.update.mockResolvedValue({ ...lesson, version: 4, documentBody: "## Changed\n" });
    const wrapper = await open();
    await vi.waitFor(() => expect(wrapper.find("[data-testid=update-discard]").exists()).toBe(true));
    await write(wrapper, "<h2>Changed</h2>");
    // The save moved the update on to version 6; the page reads it back.
    rpc.course.get.mockResolvedValue({ status: "published", update: { ...update, version: 6 } });
    await submit(wrapper);
    await vi.waitFor(() => expect(rpc.lesson.update).toHaveBeenCalled());
    await flushPromises();
    confirm.mockResolvedValueOnce(true);
    rpc.courseUpdate.discard.mockResolvedValue({});
    await wrapper.get("[data-testid=update-discard]").trigger("click");
    await flushPromises();
    expect(rpc.courseUpdate.discard).toHaveBeenCalledWith({ courseId: "22222222-2222-4222-8222-222222222222", expectedVersion: 6 });
  });
});
