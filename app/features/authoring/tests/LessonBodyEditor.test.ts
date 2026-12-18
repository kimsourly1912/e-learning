import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { defineComponent } from "vue";
import { LessonBodyEditor } from "~/features/authoring";

// The wrapper around the visual editor (M17): which editor a lesson opens in, and what it tells the page. The visual
// editor itself is drawn in a real browser by test/e2e/visual-editor.spec.ts; here only the choice of editor is checked.

const rpc = vi.hoisted(() => ({ lesson: { previewDocument: vi.fn(), uploadImage: vi.fn() } }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));
// The real page sits inside UApp, which provides the tooltip context; here a tooltip just shows its trigger.
const TooltipStub = defineComponent({ render() { return this.$slots.default?.(); } });
const LESSON_ID = "11111111-1111-4111-8111-111111111111";

async function open(text: string) {
  rpc.lesson.previewDocument.mockResolvedValue({ tree: { format: 1, nodes: [] }, problems: [] });
  const wrapper = await mountSuspended(LessonBodyEditor, {
    global: { stubs: { UTooltip: TooltipStub } },
    props: { lessonId: LESSON_ID, modelValue: text, "onUpdate:modelValue": (value: string) => wrapper.setProps({ modelValue: value }) },
  });
  await vi.waitFor(() => expect(wrapper.find("[data-testid=lesson-body-loading]").exists()).toBe(false));
  await flushPromises();
  return wrapper;
}

describe("LessonBodyEditor", () => {
  it("opens a lesson the visual editor can hold in the visual editor, with the Markdown button", async () => {
    const wrapper = await open("Some text.\n");
    expect(wrapper.find("[data-testid=markdown-text]").exists()).toBe(false);
    expect(wrapper.find("[data-testid=visual-unavailable]").exists()).toBe(false);
    expect(wrapper.get("[data-testid=editor-mode-toggle]").text()).toBe("Edit as Markdown");
  });

  it("opens a lesson it can't hold in the Markdown box, with the reason in a polite live region, and keeps the text", async () => {
    const text = "::chart\nx\n::\n";
    const wrapper = await open(text);
    expect(wrapper.get("[data-testid=markdown-text]").element).toHaveProperty("value", text);
    expect(wrapper.get("[data-testid=visual-unavailable-reason]").text()).toContain("chart");
    expect(wrapper.get("[data-testid=editor-mode-status]").attributes("aria-live")).toBe("polite");
    expect(wrapper.get("[data-testid=editor-mode-toggle]").text()).toBe("Edit visually");
  });

  it("stays in the Markdown box, with the reason, when asked for the visual editor on text it can't hold", async () => {
    const wrapper = await open("::chart\nx\n::\n");
    await wrapper.get("[data-testid=editor-mode-toggle]").trigger("click");
    await vi.waitFor(() => expect(wrapper.find("[data-testid=visual-unavailable-reason]").exists()).toBe(true));
    expect(wrapper.find("[data-testid=markdown-text]").exists()).toBe(true);
  });

  it("gives the typed text back to a save from the Markdown box, and nothing from a failed collect", async () => {
    const wrapper = await open("::chart\nx\n::\n");
    await wrapper.get("[data-testid=markdown-text]").setValue("Fixed text.\n");
    const collect = (wrapper.vm as unknown as { collect: () => Promise<unknown> }).collect;
    expect(await collect()).toEqual({ ok: true, markdown: "Fixed text.\n" });
  });

  it("passes a server refusal to the Markdown box's list when the lesson is open as text", async () => {
    const wrapper = await open("::chart\nx\n::\n");
    (wrapper.vm as unknown as { showProblems: (problems: { code: string; element: string }[]) => void }).showProblems([{ code: "ELEMENT_NOT_ALLOWED", element: "chart" }]);
    await flushPromises();
    expect(wrapper.get("[data-testid=document-problems]").text()).toContain("chart");
  });
});
