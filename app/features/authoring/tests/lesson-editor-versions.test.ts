import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { enableAutoUnmount, flushPromises } from "@vue/test-utils";
import { ORPCError } from "@orpc/client";
import type { Editor } from "@tiptap/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent } from "vue";
import { setSignedIn } from "~/features/auth";
import FilePickButton from "~/features/authoring/components/FilePickButton.vue";
import LessonFileTools from "~/features/authoring/components/LessonFileTools.vue";
import LessonQuizEditor from "~/features/authoring/components/LessonQuizEditor.vue";
import LessonPage from "~/pages/author/courses/[id]/lessons/[lessonId].vue";

// Which lesson version each call of the lesson page sends. The form may take a new version only when the change came
// from this tab: a save with a version it never read would overwrite another tab's work with no 409.

const rpc = vi.hoisted(() => ({
  lesson: { get: vi.fn(), update: vi.fn(), uploadPdf: vi.fn(), removePdf: vi.fn(), previewDocument: vi.fn() },
  course: { get: vi.fn() },
  question: { listForLesson: vi.fn(), reorder: vi.fn() },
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

// A page left open would hear the next test's Ctrl+S.
enableAutoUnmount(afterEach);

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

describe("lesson page: an answer that holds another tab's save", () => {
  // The server reads the lesson again after its write, so another tab's save in between is in the answer: its version is
  // then more than one above the version sent.
  const newer = { ...lesson, version: 5, title: "Newer", documentBody: "Other tab\n" };

  it.each(["uploadPdf", "removePdf"] as const)("%s: shows the new lesson and the notice, and the form keeps its version", async (call) => {
    const removing = call === "removePdf";
    rpc.lesson[call].mockResolvedValue({ ...newer, pdfUrl: removing ? null : PDF_URL });
    rpc.lesson.update.mockRejectedValueOnce(stale());
    const wrapper = await open({ ...lesson, pdfUrl: removing ? PDF_URL : null });
    await tiptapOf(wrapper);
    await typeTitle(wrapper, "Typed");
    if (removing) await wrapper.findAll("button").find((button) => button.text() === "Remove PDF")!.trigger("click");
    else await pickPdf(wrapper);
    await flushPromises();

    expect(hasConflict(wrapper)).toBe(true);
    expect(wrapper.text()).toContain(removing ? "Attach PDF" : "Replace PDF");
    expect(titleOf(wrapper)).toBe("Typed");
    rpc.lesson.get.mockResolvedValue(newer);
    expect(await savedWith({ wrapper, count: 1 })).toMatchObject({ expectedVersion: 3, title: "Typed" });

    await loadLatest(wrapper);
    expect(titleOf(wrapper)).toBe("Newer");
  });

  it("a save: keeps the text typed meanwhile, doesn't say it was saved, and the next save gets its 409", async () => {
    const answer = Promise.withResolvers<object>();
    rpc.lesson.update.mockReturnValueOnce(answer.promise).mockRejectedValueOnce(stale());
    const wrapper = await open();
    const editor = await tiptapOf(wrapper);
    editor.commands.setContent("<p>Sent</p>");
    await flushPromises();
    await savedWith({ wrapper, count: 1 });
    editor.commands.insertContentAt(editor.state.doc.content.size - 1, " and more");
    answer.resolve(newer);

    await vi.waitFor(() => expect(hasConflict(wrapper)).toBe(true));
    expect(toast.add).not.toHaveBeenCalled();
    expect(editor.getText()).toBe("Sent and more");
    expect(titleOf(wrapper)).toBe("Reading");
    expect(wrapper.get("[data-testid=save-state]").text()).toBe("Unsaved changes");
    expect(await savedWith({ wrapper, count: 2 })).toMatchObject({ expectedVersion: 3, documentBody: "Sent and more\n" });
  });
});

describe("lesson page: one of save, attach and remove at a time", () => {
  const buttonOf = (options: { wrapper: Page; label: string }) =>
    options.wrapper.findAll("button").find((button) => button.text() === options.label)!;
  const isOff = (options: { wrapper: Page; label: string }) => buttonOf(options).attributes("disabled") !== undefined;
  const pressCtrlS = () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "s", ctrlKey: true, bubbles: true, cancelable: true }));
  const SAVE_WAITS = { title: "Wait for the PDF to finish, then save." };

  it("a save during a PDF upload sends nothing, says why and keeps the typed title; after it, the save sends the new version", async () => {
    const answer = Promise.withResolvers<object>();
    rpc.lesson.uploadPdf.mockReturnValue(answer.promise);
    rpc.lesson.update.mockResolvedValue({ ...lesson, version: 5, title: "Typed", pdfUrl: PDF_URL });
    const wrapper = await open();
    await tiptapOf(wrapper);
    await typeTitle(wrapper, "Typed");
    await pickPdf(wrapper);
    expect(isOff({ wrapper, label: "Save" })).toBe(true);

    await wrapper.get("form").trigger("submit");
    await vi.waitFor(() => expect(toast.add).toHaveBeenCalledExactlyOnceWith(SAVE_WAITS));
    pressCtrlS();
    await vi.waitFor(() => expect(toast.add).toHaveBeenCalledTimes(2));
    expect(toast.add).toHaveBeenLastCalledWith(SAVE_WAITS);
    expect(rpc.lesson.update).not.toHaveBeenCalled();
    expect(titleOf(wrapper)).toBe("Typed");
    expect(wrapper.get("[data-testid=save-state]").text()).toBe("Unsaved changes");

    answer.resolve({ ...lesson, version: 4, pdfUrl: PDF_URL });
    await flushPromises();
    expect(isOff({ wrapper, label: "Save" })).toBe(false);
    expect(await savedWith({ wrapper, count: 1 })).toMatchObject({ expectedVersion: 4, title: "Typed" });
  });

  it("a save while the PDF is being removed sends nothing either", async () => {
    rpc.lesson.removePdf.mockReturnValue(new Promise(() => {}));
    const wrapper = await open({ ...lesson, pdfUrl: PDF_URL });
    await tiptapOf(wrapper);
    await typeTitle(wrapper, "Typed");
    await buttonOf({ wrapper, label: "Remove PDF" }).trigger("click");
    await wrapper.get("form").trigger("submit");
    await vi.waitFor(() => expect(toast.add).toHaveBeenCalledExactlyOnceWith(SAVE_WAITS));
    expect(rpc.lesson.update).not.toHaveBeenCalled();
  });

  it("turns the PDF buttons off during a save, and a file picked then is not sent and says why", async () => {
    const answer = Promise.withResolvers<object>();
    rpc.lesson.update.mockReturnValue(answer.promise);
    const wrapper = await open({ ...lesson, pdfUrl: PDF_URL });
    await tiptapOf(wrapper);
    await typeTitle(wrapper, "Typed");
    await savedWith({ wrapper, count: 1 });
    expect(isOff({ wrapper, label: "Replace PDF" })).toBe(true);
    expect(isOff({ wrapper, label: "Remove PDF" })).toBe(true);

    // The file window was already open when the save started.
    await pickPdf(wrapper);
    expect(rpc.lesson.uploadPdf).not.toHaveBeenCalled();
    expect(toast.add).toHaveBeenCalledExactlyOnceWith({ title: "Wait for the save to finish, then attach the PDF." });

    answer.resolve({ ...lesson, version: 4, title: "Typed", pdfUrl: PDF_URL });
    await flushPromises();
    await vi.waitFor(() => expect(isOff({ wrapper, label: "Replace PDF" })).toBe(false));
    expect(isOff({ wrapper, label: "Remove PDF" })).toBe(false);
  });

  it("a file picked while another PDF change is on its way is not sent and says why", async () => {
    rpc.lesson.uploadPdf.mockReturnValue(new Promise(() => {}));
    const wrapper = await open();
    await pickPdf(wrapper);
    await pickPdf(wrapper);
    expect(rpc.lesson.uploadPdf).toHaveBeenCalledTimes(1);
    expect(toast.add).toHaveBeenCalledExactlyOnceWith({ title: "Wait for the PDF to finish, then try again." });
  });

  it("turns Attach PDF off during a save", async () => {
    rpc.lesson.update.mockReturnValue(new Promise(() => {}));
    const wrapper = await open();
    await tiptapOf(wrapper);
    await typeTitle(wrapper, "Typed");
    await savedWith({ wrapper, count: 1 });
    expect(isOff({ wrapper, label: "Attach PDF" })).toBe(true);
  });
});

describe("lesson page: a file imported after a PDF change", () => {
  /** Loads a file as the author does after the review; `version` is the file's own, if it has one. */
  async function importFile(options: { wrapper: Page; version?: number }) {
    const { wrapper, version } = options;
    rpc.lesson.previewDocument.mockResolvedValue({ tree: { format: 1, nodes: [] }, problems: [] });
    wrapper.findComponent(LessonFileTools).vm.$emit("load", {
      frontMatter: { format: "lesson/v1", title: "From a file", ...(version === undefined ? {} : { version }) },
      body: "## From a file\n",
      replaceAnyway: false,
    });
    await flushPromises();
  }

  it.each([
    { file: "exported after the change", version: 4, sent: 4 },
    { file: "with no version", version: undefined, sent: 4 },
    { file: "older than the page", version: 2, sent: 2 },
  ])("a file $file is saved with version $sent", async ({ version, sent }) => {
    rpc.lesson.uploadPdf.mockResolvedValue({ ...lesson, version: 4, pdfUrl: PDF_URL });
    rpc.lesson.update.mockResolvedValue({ ...lesson, version: 5 });
    const wrapper = await open();
    await tiptapOf(wrapper);
    await pickPdf(wrapper);
    await importFile({ wrapper, version });
    expect(await savedWith({ wrapper, count: 1 })).toMatchObject({ expectedVersion: sent, title: "From a file" });
  });

  it("a PDF attached after a 409 leaves the old form's version, so a file with no version still gets its 409", async () => {
    rpc.lesson.uploadPdf.mockRejectedValueOnce(stale()).mockResolvedValueOnce({ ...lesson, version: 6, pdfUrl: PDF_URL });
    rpc.lesson.update.mockRejectedValue(stale());
    const wrapper = await open();
    await tiptapOf(wrapper);
    rpc.lesson.get.mockResolvedValue({ ...lesson, version: 5 });
    await pickPdf(wrapper);
    await pickPdf(wrapper);
    await importFile({ wrapper });
    expect(await savedWith({ wrapper, count: 1 })).toMatchObject({ expectedVersion: 3 });
  });

  it("a PDF answer that holds another tab's save leaves it too", async () => {
    rpc.lesson.uploadPdf.mockResolvedValue({ ...lesson, version: 5, pdfUrl: PDF_URL });
    rpc.lesson.update.mockRejectedValue(stale());
    const wrapper = await open();
    await tiptapOf(wrapper);
    await pickPdf(wrapper);
    await importFile({ wrapper });
    expect(await savedWith({ wrapper, count: 1 })).toMatchObject({ expectedVersion: 3 });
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

  it("leaves the form's version when the answer holds another tab's save too", async () => {
    rpc.lesson.update.mockRejectedValue(stale());
    const wrapper = await open(quizLesson);
    await typeTitle(wrapper, "Typed");
    await reorder({ wrapper, previous: 3, next: 5 });
    expect(await savedWith({ wrapper, count: 1 })).toMatchObject({ expectedVersion: 3, title: "Typed" });
  });

  it("leaves the shown lesson's version then too, so loading it doesn't put its older title on the newer version", async () => {
    rpc.lesson.update.mockRejectedValue(stale());
    const wrapper = await open(quizLesson);
    rpc.lesson.get.mockResolvedValue({ ...quizLesson, version: 5 });
    await savedWith({ wrapper, count: 1 });
    await reorder({ wrapper, previous: 5, next: 7 });
    await loadLatest(wrapper);
    expect(await savedWith({ wrapper, count: 2 })).toMatchObject({ expectedVersion: 5 });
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

describe("lesson page: a question reorder after a save", () => {
  const questionOf = (options: { id: string; prompt: string }) => ({
    id: options.id,
    version: 1,
    question: { type: "single", prompt: options.prompt },
  });
  const first = questionOf({ id: "33333333-3333-4333-8333-333333333333", prompt: "First?" });
  const second = questionOf({ id: "44444444-4444-4444-8444-444444444444", prompt: "Second?" });

  async function openQuiz() {
    rpc.question.listForLesson.mockResolvedValue({ lessonVersion: 3, questions: [first, second] });
    return open(quizLesson);
  }

  async function moveFirstDown(wrapper: Page) {
    await wrapper.get("[data-testid=question-0] [aria-label='Move question down']").trigger("click");
    await flushPromises();
  }

  it("sends the version the save made, and the next save sends the reorder's", async () => {
    rpc.lesson.update.mockResolvedValueOnce({ ...quizLesson, version: 4, title: "Typed" }).mockResolvedValueOnce({ ...quizLesson, version: 6 });
    rpc.question.reorder.mockResolvedValue({ lessonVersion: 5, questions: [second, first] });
    const wrapper = await openQuiz();
    await typeTitle(wrapper, "Typed");
    expect(await savedWith({ wrapper, count: 1 })).toMatchObject({ expectedVersion: 3, title: "Typed" });
    await moveFirstDown(wrapper);
    expect(rpc.question.reorder).toHaveBeenCalledExactlyOnceWith({ lessonId: LESSON_ID, expectedVersion: 4, questionIds: [second.id, first.id] });
    expect(await savedWith({ wrapper, count: 2 })).toMatchObject({ expectedVersion: 5 });
  });

  it("sends the old version when the save's answer holds another tab's save too, so it gets its 409", async () => {
    rpc.lesson.update.mockResolvedValue({ ...quizLesson, version: 5, title: "Newer" });
    rpc.question.reorder.mockRejectedValue(stale());
    const wrapper = await openQuiz();
    await typeTitle(wrapper, "Typed");
    await savedWith({ wrapper, count: 1 });
    await moveFirstDown(wrapper);
    expect(rpc.question.reorder).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ expectedVersion: 3 }));
  });

  it("sends the version its questions were read at when that isn't the one the save sent", async () => {
    rpc.lesson.update.mockResolvedValue({ ...quizLesson, version: 4 });
    rpc.question.reorder.mockRejectedValue(stale());
    rpc.question.listForLesson.mockResolvedValue({ lessonVersion: 2, questions: [first, second] });
    const wrapper = await open(quizLesson);
    await savedWith({ wrapper, count: 1 });
    await moveFirstDown(wrapper);
    expect(rpc.question.reorder).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ expectedVersion: 2 }));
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

  it("keeps them when the author opens the preview before the answer comes", async () => {
    const answer = Promise.withResolvers<object>();
    rpc.lesson.update.mockReturnValueOnce(answer.promise);
    rpc.lesson.previewDocument.mockResolvedValue({ tree: { format: 1, nodes: [] }, problems: [] });
    const wrapper = await open();
    const editor = await tiptapOf(wrapper);
    editor.commands.setContent("<p>Sent</p>");
    await flushPromises();
    await savedWith({ wrapper, count: 1 });

    editor.commands.insertContentAt(editor.state.doc.content.size - 1, " and more");
    await wrapper.get("[data-testid=preview-toggle]").trigger("click");
    await vi.waitFor(() => expect(rpc.lesson.previewDocument).toHaveBeenCalledWith({ id: LESSON_ID, documentBody: "Sent and more\n" }));
    answer.resolve({ ...lesson, version: 4, documentBody: "Sent\n" });
    await vi.waitFor(() => expect(toast.add).toHaveBeenCalledWith({ title: "Lesson saved" }));
    expect(editor.getText()).toBe("Sent and more");
    await vi.waitFor(() => expect(wrapper.get("[data-testid=save-state]").text()).toBe("Unsaved changes"));
  });
});
