import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { ORPCError } from "@orpc/client";
import type { Editor } from "@tiptap/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent } from "vue";
import { setSignedIn } from "~/features/auth";
import FilePickButton from "~/features/authoring/components/FilePickButton.vue";
import LessonQuizEditor from "~/features/authoring/components/LessonQuizEditor.vue";
import LessonPage from "~/pages/author/courses/[id]/lessons/[lessonId].vue";

// Which lesson version each call of the lesson page sends. The form may take a new version only when the change came
// from this tab: a save with a version it never read would overwrite another tab's work with no 409.

const rpc = vi.hoisted(() => ({
  lesson: { get: vi.fn(), update: vi.fn(), uploadPdf: vi.fn(), removePdf: vi.fn(), previewDocument: vi.fn() },
  course: { get: vi.fn() },
  question: { listForLesson: vi.fn() },
}));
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
  pdfUrl: null as string | null,
  documentBody: "## Hello\n" as string | null,
};
const quizLesson = { ...lesson, type: "quiz", documentBody: null };
const PDF_URL = "/files/lesson-pdfs/a.pdf";
const stale = () => new ORPCError("VERSION_CONFLICT", { status: 409 });
const pdf = () => new File(["%PDF-1.7"], "notes.pdf", { type: "application/pdf" });

beforeEach(() => {
  vi.resetAllMocks();
  // The page needs an account (the signed-in middleware).
  setSignedIn(true);
  rpc.course.get.mockResolvedValue({ status: "draft" });
  rpc.question.listForLesson.mockResolvedValue({ lessonVersion: 3, questions: [] });
});

// The real page sits inside UApp, which provides the tooltip context; here a tooltip just shows its trigger.
const TooltipStub = defineComponent({ inheritAttrs: false, render() { return this.$slots.default?.(); } });

type Page = Awaited<ReturnType<typeof open>>;

async function open(view: object = lesson) {
  rpc.lesson.get.mockResolvedValue(view);
  const wrapper = await mountSuspended(LessonPage, { ...{ route: `/author/courses/22222222-2222-4222-8222-222222222222/lessons/${LESSON_ID}` }, global: { stubs: { UTooltip: TooltipStub } } });
  await flushPromises();
  return wrapper;
}

/** The TipTap editor of the lesson's text, once it is drawn. A document can't be saved before that. */
async function tiptapOf(wrapper: Page) {
  let editor: Editor | undefined;
  await vi.waitFor(() => {
    editor = (wrapper.findComponent({ name: "UEditor" }).vm as unknown as { editor?: Editor } | undefined)?.editor;
    expect(editor).toBeDefined();
  }, { timeout: 5000 });
  return editor as Editor;
}

async function pickPdf(wrapper: Page) {
  wrapper.findComponent(FilePickButton).vm.$emit("pick", pdf());
  await flushPromises();
}

const typeTitle = (wrapper: Page, title: string) => wrapper.get("[data-testid=lesson-title]").setValue(title);
const titleOf = (wrapper: Page) => (wrapper.get("[data-testid=lesson-title]").element as HTMLInputElement).value;

/** Presses Save and gives the call it made (the `count`th one), so a save that sends nothing fails here. */
async function savedWith(options: { wrapper: Page; count: number }) {
  const { wrapper, count } = options;
  await wrapper.get("form").trigger("submit");
  await vi.waitFor(() => expect(rpc.lesson.update).toHaveBeenCalledTimes(count));
  await flushPromises();
  return rpc.lesson.update.mock.calls[count - 1]![0];
}

const hasConflict = (wrapper: Page) => wrapper.find("[data-testid=version-conflict]").exists();

async function loadLatest(wrapper: Page) {
  await wrapper.get("[data-testid=version-conflict] button").trigger("click");
  await flushPromises();
}

describe("lesson page: the PDF and the form's version", () => {
  it("attaching a PDF sends the lesson's version, keeps the typed title, and the next save sends the new version", async () => {
    rpc.lesson.uploadPdf.mockResolvedValue({ ...lesson, version: 4, pdfUrl: PDF_URL });
    rpc.lesson.update.mockResolvedValue({ ...lesson, version: 5, title: "Typed", pdfUrl: PDF_URL });
    const wrapper = await open();
    await tiptapOf(wrapper);
    await typeTitle(wrapper, "Typed");

    await pickPdf(wrapper);
    expect(rpc.lesson.uploadPdf).toHaveBeenCalledExactlyOnceWith({ id: LESSON_ID, expectedVersion: 3, file: expect.any(File) });
    expect(titleOf(wrapper)).toBe("Typed");
    expect(hasConflict(wrapper)).toBe(false);

    expect(await savedWith({ wrapper, count: 1 })).toMatchObject({ expectedVersion: 4, title: "Typed" });
  });

  it("removing the PDF does the same", async () => {
    rpc.lesson.removePdf.mockResolvedValue({ ...lesson, version: 4 });
    rpc.lesson.update.mockResolvedValue({ ...lesson, version: 5, title: "Typed" });
    const wrapper = await open({ ...lesson, pdfUrl: PDF_URL });
    await tiptapOf(wrapper);
    await typeTitle(wrapper, "Typed");

    await wrapper.findAll("button").find((button) => button.text() === "Remove PDF")!.trigger("click");
    await flushPromises();
    expect(rpc.lesson.removePdf).toHaveBeenCalledExactlyOnceWith({ id: LESSON_ID, expectedVersion: 3 });
    expect(titleOf(wrapper)).toBe("Typed");
    expect(await savedWith({ wrapper, count: 1 })).toMatchObject({ expectedVersion: 4, title: "Typed" });
  });

  it("a PDF refused with 409 keeps the typed title and the old version, until the author loads the latest", async () => {
    rpc.lesson.uploadPdf.mockRejectedValueOnce(stale());
    rpc.lesson.update.mockRejectedValue(stale());
    const wrapper = await open();
    await tiptapOf(wrapper);
    await typeTitle(wrapper, "Typed");
    rpc.lesson.get.mockResolvedValue({ ...lesson, version: 5, title: "Newer" });

    await pickPdf(wrapper);
    expect(hasConflict(wrapper)).toBe(true);
    expect(titleOf(wrapper)).toBe("Typed");
    expect(await savedWith({ wrapper, count: 1 })).toMatchObject({ expectedVersion: 3, title: "Typed" });
    expect(hasConflict(wrapper)).toBe(true);

    await loadLatest(wrapper);
    expect(hasConflict(wrapper)).toBe(false);
    expect(titleOf(wrapper)).toBe("Newer");
    await tiptapOf(wrapper);
    await typeTitle(wrapper, "Newer still");
    // The editor opened again, and a save sends nothing until it is ready.
    await vi.waitFor(() => expect(wrapper.find("[data-testid=visual-editor]").exists()).toBe(true), { timeout: 5000 });
    expect(await savedWith({ wrapper, count: 2 })).toMatchObject({ expectedVersion: 5, title: "Newer still" });
  });

  it("a PDF attached after a 409 goes against the latest lesson, but the older form keeps its own version", async () => {
    rpc.lesson.uploadPdf.mockRejectedValueOnce(stale()).mockResolvedValueOnce({ ...lesson, version: 6, pdfUrl: PDF_URL });
    rpc.lesson.update.mockRejectedValue(stale());
    const wrapper = await open();
    await tiptapOf(wrapper);
    await typeTitle(wrapper, "Typed");
    rpc.lesson.get.mockResolvedValue({ ...lesson, version: 5 });

    await pickPdf(wrapper);
    await pickPdf(wrapper);
    expect(rpc.lesson.uploadPdf.mock.calls.map(([input]) => input.expectedVersion)).toEqual([3, 5]);
    expect(await savedWith({ wrapper, count: 1 })).toMatchObject({ expectedVersion: 3, title: "Typed" });
  });
});

describe("lesson page: a question reorder and the form's version", () => {
  function reorder(options: { wrapper: Page; previous: number; next: number }) {
    const { wrapper, previous, next } = options;
    wrapper.findComponent(LessonQuizEditor).vm.$emit("lessonVersion", previous, next);
    return flushPromises();
  }

  it("moves the form's version when the form held the previous one", async () => {
    rpc.lesson.update.mockResolvedValue({ ...quizLesson, version: 5 });
    const wrapper = await open(quizLesson);
    await reorder({ wrapper, previous: 3, next: 4 });
    expect(await savedWith({ wrapper, count: 1 })).toEqual({ id: LESSON_ID, expectedVersion: 4, title: "Reading", durationSeconds: 600 });
  });

  it("leaves a form filled from an older version alone", async () => {
    rpc.lesson.update.mockRejectedValue(stale());
    const wrapper = await open(quizLesson);
    await typeTitle(wrapper, "Typed");
    rpc.lesson.get.mockResolvedValue({ ...quizLesson, version: 5, title: "Newer" });
    expect(await savedWith({ wrapper, count: 1 })).toMatchObject({ expectedVersion: 3 });

    // The quiz editor holds the latest version (5); the form still holds 3.
    await reorder({ wrapper, previous: 5, next: 6 });
    expect(titleOf(wrapper)).toBe("Typed");
    expect(await savedWith({ wrapper, count: 2 })).toMatchObject({ expectedVersion: 3, title: "Typed" });
  });

  it("moves the shown lesson with a reorder made after a 409, so loading the latest sends that version", async () => {
    rpc.lesson.update.mockRejectedValue(stale());
    const wrapper = await open(quizLesson);
    rpc.lesson.get.mockResolvedValue({ ...quizLesson, version: 5 });
    await savedWith({ wrapper, count: 1 });
    await reorder({ wrapper, previous: 5, next: 6 });
    await loadLatest(wrapper);
    expect(await savedWith({ wrapper, count: 2 })).toMatchObject({ expectedVersion: 6 });
  });
});

describe("lesson page: typing while a save is on its way", () => {
  it("keeps the letters typed in the text, counts them as unsaved and sends them with the next save", async () => {
    const answer = Promise.withResolvers<object>();
    rpc.lesson.update.mockReturnValueOnce(answer.promise);
    const wrapper = await open();
    const editor = await tiptapOf(wrapper);
    editor.commands.setContent("<p>Sent</p>");
    await flushPromises();
    await savedWith({ wrapper, count: 1 });

    editor.commands.insertContentAt(editor.state.doc.content.size - 1, " and more");
    answer.resolve({ ...lesson, version: 4, documentBody: "Sent\n" });
    await vi.waitFor(() => expect(toast.add).toHaveBeenCalledWith({ title: "Lesson saved" }));
    // The same editor: a save never opens it again.
    expect(await tiptapOf(wrapper)).toBe(editor);
    expect(editor.getText()).toBe("Sent and more");
    await vi.waitFor(() => expect(wrapper.get("[data-testid=save-state]").text()).toBe("Unsaved changes"));

    rpc.lesson.update.mockResolvedValueOnce({ ...lesson, version: 5, documentBody: "Sent and more\n" });
    expect(await savedWith({ wrapper, count: 2 })).toMatchObject({ expectedVersion: 4, documentBody: "Sent and more\n" });
    await vi.waitFor(() => expect(wrapper.get("[data-testid=save-state]").text()).toBe("All changes saved"));
  });
});
