import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { ORPCError } from "@orpc/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MarkdownEditor } from "~/features/authoring";

const rpc = vi.hoisted(() => ({ lesson: { previewDocument: vi.fn(), uploadImage: vi.fn() } }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));
const toast = vi.hoisted(() => ({ add: vi.fn() }));
mockNuxtImport("useToast", () => () => toast);

const LESSON_ID = "11111111-1111-4111-8111-111111111111";
const emptyPreview = { tree: { format: 1, nodes: [] }, problems: [] };

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  rpc.lesson.previewDocument.mockResolvedValue(emptyPreview);
});
afterEach(() => vi.useRealTimers());

async function open(modelValue = "") {
  const wrapper = await mountSuspended(MarkdownEditor, {
    props: { lessonId: LESSON_ID, modelValue, "onUpdate:modelValue": (value: string) => wrapper.setProps({ modelValue: value }) },
  });
  await flushPromises();
  return wrapper;
}

/** Reka UI opens a tab on mousedown, as a person does. */
async function openPreviewTab(wrapper: Awaited<ReturnType<typeof open>>) {
  await wrapper.findAll("[role=tab]")[1]!.trigger("mousedown", { button: 0 });
}

const text = (wrapper: Awaited<ReturnType<typeof open>>) => wrapper.get("textarea").element.value;

describe("MarkdownEditor: checking while typing", () => {
  it("sends the text to lesson.previewDocument a moment after typing stops, not on every key", async () => {
    const wrapper = await open();
    expect(rpc.lesson.previewDocument).not.toHaveBeenCalled(); // empty text: nothing to check
    await wrapper.get("textarea").setValue("# Hello");
    await wrapper.get("textarea").setValue("# Hello world");
    expect(rpc.lesson.previewDocument).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(700);
    await flushPromises();
    expect(rpc.lesson.previewDocument).toHaveBeenCalledTimes(1);
    expect(rpc.lesson.previewDocument).toHaveBeenCalledWith({ id: LESSON_ID, documentBody: "# Hello world" });
  });

  it("lists every problem next to the text, with its code, element and detail", async () => {
    rpc.lesson.previewDocument.mockResolvedValue({
      tree: { format: 1, nodes: [] },
      problems: [
        { code: "ELEMENT_NOT_ALLOWED", element: "chart" },
        { code: "CODE_LANGUAGE_NOT_ALLOWED", element: "pre", detail: "python" },
      ],
    });
    const wrapper = await open("::chart\n::\n");
    const items = wrapper.findAll("[data-testid=document-problem]");
    expect(items).toHaveLength(2);
    expect(items[0]!.text()).toContain('"chart" isn\'t allowed here.');
    expect(items[0]!.text()).toContain("ELEMENT_NOT_ALLOWED");
    expect(items[1]!.text()).toContain("python");
    expect(items[1]!.text()).toContain("CODE_LANGUAGE_NOT_ALLOWED");
    expect(wrapper.get("[data-testid=document-problems]").text()).toContain("2 things to fix");
    // Found while typing: read out politely at the next pause, not as an alert.
    expect(wrapper.get("[data-testid=document-problems]").attributes("role")).toBeUndefined();
    expect(wrapper.get("[data-testid=document-check-status]").attributes("aria-live")).toBe("polite");
  });

  it("keeps the text and says so when the check itself fails", async () => {
    rpc.lesson.previewDocument.mockRejectedValue(new ORPCError("DOCUMENT_TOO_LARGE", { status: 400 }));
    const wrapper = await open("x");
    expect(wrapper.get("[data-testid=document-check-error]").text()).toContain("too large");
    expect(text(wrapper)).toBe("x");
    expect(toast.add).not.toHaveBeenCalled();
    expect(wrapper.get("[data-testid=document-check-error]").attributes("role")).toBeUndefined();
  });

  it("uses only the newest answer when an older check arrives late", async () => {
    let finishFirst: (value: unknown) => void = () => {};
    rpc.lesson.previewDocument.mockImplementationOnce(() => new Promise((resolve) => { finishFirst = resolve; }));
    rpc.lesson.previewDocument.mockResolvedValueOnce({ tree: { format: 1, nodes: [] }, problems: [] });
    const wrapper = await open("first");
    await wrapper.get("textarea").setValue("second");
    await vi.advanceTimersByTimeAsync(700);
    await flushPromises();
    finishFirst({ tree: { format: 1, nodes: [] }, problems: [{ code: "ELEMENT_NOT_ALLOWED", element: "old" }] });
    await flushPromises();
    expect(wrapper.find("[data-testid=document-problems]").exists()).toBe(false);
  });

  it("shows the problems of a refused save at once", async () => {
    const wrapper = await open("x");
    (wrapper.vm as unknown as { showProblems: (list: unknown[]) => void }).showProblems([{ code: "LINK_NOT_ALLOWED", element: "a", detail: "//evil.example" }]);
    await flushPromises();
    expect(wrapper.get("[data-testid=document-problem]").text()).toContain("//evil.example");
    // A refused save is the one alert.
    expect(wrapper.get("[data-testid=document-problems]").attributes("role")).toBe("alert");
    // The next check while typing makes it a polite list again.
    rpc.lesson.previewDocument.mockResolvedValue({ tree: { format: 1, nodes: [] }, problems: [{ code: "LINK_NOT_ALLOWED", element: "a" }] });
    await wrapper.get("textarea").setValue("y");
    await vi.advanceTimersByTimeAsync(700);
    await flushPromises();
    expect(wrapper.get("[data-testid=document-problems]").attributes("role")).toBeUndefined();
  });
});

describe("MarkdownEditor: Preview tab", () => {
  it("draws the tree the server returned, with the video as a label", async () => {
    rpc.lesson.previewDocument.mockResolvedValue({
      tree: { format: 1, nodes: [["h2", {}, "Hello"], ["video-embed", { provider: "youtube", id: "dQw4w9WgXcQ", title: "Clip" }]] },
      problems: [],
    });
    const wrapper = await open("## Hello");
    expect(wrapper.find("[data-testid=markdown-preview]").exists()).toBe(false);
    await openPreviewTab(wrapper);
    await flushPromises();
    const preview = wrapper.get("[data-testid=markdown-preview]");
    expect(preview.get("h2").text()).toBe("Hello");
    expect(preview.find("[data-testid=video-embed-preview]").exists()).toBe(true);
    expect(preview.find("iframe").exists()).toBe(false);
  });

  it("asks for nothing to show when the text is empty", async () => {
    const wrapper = await open("");
    await openPreviewTab(wrapper);
    await flushPromises();
    expect(wrapper.get("[data-testid=markdown-preview]").text()).toContain("Nothing to show yet");
  });
});

describe("MarkdownEditor: images", () => {
  it("uploads an image and inserts it with a description to type over", async () => {
    rpc.lesson.uploadImage.mockResolvedValue({ src: `/files/lesson-images/${LESSON_ID}/22222222-2222-4222-8222-222222222222.webp` });
    const wrapper = await open("Intro");
    const input = wrapper.get("input[type=file]");
    const file = new File([new Uint8Array([1])], "a.png", { type: "image/png" });
    Object.defineProperty(input.element, "files", { value: [file], configurable: true });
    await input.trigger("change");
    await flushPromises();
    expect(rpc.lesson.uploadImage).toHaveBeenCalledWith({ id: LESSON_ID, file });
    expect(text(wrapper)).toBe(`Intro\n\n![Describe the image](/files/lesson-images/${LESSON_ID}/22222222-2222-4222-8222-222222222222.webp)\n`);
  });

  it("keeps the text and toasts when the upload fails", async () => {
    rpc.lesson.uploadImage.mockRejectedValue(new ORPCError("FILE_TYPE_NOT_ALLOWED", { status: 400 }));
    const wrapper = await open("Intro");
    const input = wrapper.get("input[type=file]");
    Object.defineProperty(input.element, "files", { value: [new File([new Uint8Array([1])], "a.txt")], configurable: true });
    await input.trigger("change");
    await flushPromises();
    expect(text(wrapper)).toBe("Intro");
    expect(toast.add).toHaveBeenCalledWith(expect.objectContaining({ color: "error" }));
  });
});
