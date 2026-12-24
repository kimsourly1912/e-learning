import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { describe, expect, it, vi } from "vitest";
import { defineComponent } from "vue";
import type { Editor } from "@tiptap/core";
import LessonBodyEditor from "~/features/authoring/components/LessonBodyEditor.vue";

// The wrapper around the visual editor (M17, decision 0053): every lesson opens in it, a part it can't hold is locked,
// and a failed load can be retried. The editor itself is drawn in a real browser by test/e2e/visual-editor.spec.ts.

const rpc = vi.hoisted(() => ({ lesson: { previewDocument: vi.fn(), uploadImage: vi.fn() } }));
vi.mock("~/utils/rpc", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/rpc")>()), useRpc: () => rpc }));
const load = vi.hoisted(() => ({ fail: false }));
vi.mock("~/features/documents/editor", async (importOriginal) => {
  const real = await importOriginal<typeof import("~/features/documents/editor")>();
  return {
    ...real,
    openDocument: (options: Parameters<typeof real.openDocument>[0]) =>
      load.fail ? Promise.reject(new Error("offline")) : real.openDocument(options),
  };
});
// The real page sits inside UApp, which provides the tooltip context; here a tooltip just shows its trigger.
const TooltipStub = defineComponent({ inheritAttrs: false, render() { return this.$slots.default?.(); } });
const LESSON_ID = "11111111-1111-4111-8111-111111111111";

interface BodyEditor {
  collect: () => Promise<{ ok: boolean; markdown?: string }>;
  rebase: (text: string) => Promise<void>;
  visualDirty: boolean;
}

/** The TipTap editor inside the visual editor, once it is drawn. */
async function tiptapOf(wrapper: Awaited<ReturnType<typeof open>>) {
  let editor: Editor | undefined;
  await vi.waitFor(() => {
    editor = (wrapper.findComponent({ name: "UEditor" }).vm as unknown as { editor?: Editor } | undefined)?.editor;
    expect(editor).toBeDefined();
  }, { timeout: 5000 });
  return editor as Editor;
}

async function open(text: string) {
  const wrapper = await mountSuspended(LessonBodyEditor, {
    global: { stubs: { UTooltip: TooltipStub } },
    props: { lessonId: LESSON_ID, modelValue: text, "onUpdate:modelValue": (value: string) => wrapper.setProps({ modelValue: value }) },
  });
  await vi.waitFor(() => expect(wrapper.find("[data-testid=lesson-body-loading]").exists()).toBe(false), { timeout: 5000 });
  await flushPromises();
  return wrapper;
}

function bodyOf(wrapper: Awaited<ReturnType<typeof open>>) {
  return wrapper.vm as unknown as BodyEditor;
}

describe("LessonBodyEditor", () => {
  it("opens a lesson in the visual editor, with no Markdown anywhere", async () => {
    const wrapper = await open("Some text.\n");
    const editor = await tiptapOf(wrapper);
    expect(editor.getText()).toBe("Some text.");
    expect(wrapper.find("textarea").exists()).toBe(false);
    expect(wrapper.find("[data-testid=locked-note]").exists()).toBe(false);
  });

  it("covers the editor with the placeholder until the lesson is drawn, so the box is never empty", async () => {
    const wrapper = await mountSuspended(LessonBodyEditor, {
      global: { stubs: { UTooltip: TooltipStub } },
      props: { lessonId: LESSON_ID, modelValue: "Some text.\n" },
    });
    const loading = () => wrapper.find("[data-testid=lesson-body-loading]").exists();
    const seen: string[] = [];
    // Every change of the box, from the first drawing on: a placeholder, then the finished text, and nothing between.
    const note = () => {
      const text = wrapper.find("[data-testid=visual-editor]").exists() && wrapper.text().includes("Some text.");
      const now = loading() ? "placeholder" : text ? "text" : "empty";
      if (seen.at(-1) !== now) seen.push(now);
    };
    note();
    const watcher = new MutationObserver(note);
    watcher.observe(wrapper.element, { childList: true, subtree: true });
    await vi.waitFor(() => expect(loading()).toBe(false), { timeout: 5000 });
    await flushPromises();
    note();
    watcher.disconnect();
    expect(seen).toEqual(["placeholder", "text"]);
    expect(wrapper.get("[data-testid=visual-editor-box]").classes()).not.toContain("opacity-0");
  });

  it("leaves a lesson nobody edits as it was written, though a save would spell it another way", async () => {
    const written = "**[a](https://example.com)**\n";
    const wrapper = await open(written);
    expect(wrapper.find("[data-testid=locked-note]").exists()).toBe(false);
    expect(bodyOf(wrapper).visualDirty).toBe(false);
    expect(wrapper.props("modelValue")).toBe(written);
    expect(await bodyOf(wrapper).collect()).toEqual({ ok: true, markdown: written });

    const editor = await tiptapOf(wrapper);
    editor.commands.insertContentAt(editor.state.doc.content.size, { type: "paragraph", content: [{ type: "text", text: "After." }] });
    expect(await bodyOf(wrapper).collect()).toEqual({ ok: true, markdown: "[**a**](https://example.com)\n\nAfter.\n" });
  });

  it("locks a part it can't hold, says so in a polite live region, and saves that part exactly as written", async () => {
    const wrapper = await open("Before.\n\n::chart\nx\n::\n");
    const editor = await tiptapOf(wrapper);
    expect(wrapper.get("[data-testid=editor-status]").attributes("aria-live")).toBe("polite");
    expect(wrapper.get("[data-testid=locked-note]").text()).toContain("One part of this lesson can't be edited here");
    await vi.waitFor(() => expect(wrapper.find("[data-testid=locked-block]").exists()).toBe(true));

    editor.commands.insertContentAt(editor.state.doc.content.size, { type: "paragraph", content: [{ type: "text", text: "After." }] });
    expect(await bodyOf(wrapper).collect()).toEqual({ ok: true, markdown: "Before.\n\n::chart\nx\n::\n\nAfter.\n" });
  });

  it("tells the author when the editor can't load, gives nothing to a save, and opens on Try again", async () => {
    load.fail = true;
    try {
      const wrapper = await open("Some text.\n");
      expect(wrapper.get("[data-testid=editor-failed]").text()).toContain("The editor couldn't load");
      expect(await bodyOf(wrapper).collect()).toEqual({ ok: false });

      load.fail = false;
      const retry = wrapper.get("[data-testid=editor-failed]").findAll("button").find((button) => button.text() === "Try again");
      await retry?.trigger("click");
      expect((await tiptapOf(wrapper)).getText()).toBe("Some text.");
    } finally {
      load.fail = false;
    }
  });

  it("shows a task as a checkbox the author can tick", async () => {
    const wrapper = await open("- [ ] Read the brief\n");
    await tiptapOf(wrapper);
    await vi.waitFor(() => expect(wrapper.find("[data-testid=task-checkbox]").exists()).toBe(true));
    await wrapper.get("[data-testid=task-checkbox]").trigger("click");
    await flushPromises();
    expect(await bodyOf(wrapper).collect()).toEqual({ ok: true, markdown: "- [x] Read the brief\n" });
  });

  it("starts a new, unticked task on Enter after a ticked one", async () => {
    const wrapper = await open("- [x] Done\n");
    const editor = await tiptapOf(wrapper);
    // At the end of "Done" (the editor keeps an empty paragraph after the list, so "end" would land there).
    let end = 0;
    editor.state.doc.descendants((node, pos) => {
      if (node.isText && node.text === "Done") end = pos + node.nodeSize;
    });
    editor.commands.setTextSelection(end);
    editor.commands.keyboardShortcut("Enter");
    editor.commands.insertContent("Next");
    expect(await bodyOf(wrapper).collect()).toEqual({ ok: true, markdown: "- [x] Done\n- [ ] Next\n" });
  });

  it("keeps what the author types while a save is on its way, and counts it as unsaved", async () => {
    const wrapper = await open("Some text.\n");
    const editor = await tiptapOf(wrapper);
    const body = bodyOf(wrapper);
    editor.commands.insertContentAt(editor.state.doc.content.size, { type: "paragraph", content: [{ type: "text", text: "Saved line." }] });
    const collected = await body.collect();
    expect(collected).toEqual({ ok: true, markdown: "Some text.\n\nSaved line.\n" });

    // Typed after the save left, before the server answered.
    editor.commands.insertContentAt(editor.state.doc.content.size, { type: "paragraph", content: [{ type: "text", text: "Typed while saving." }] });
    await body.rebase("Some text.\n\nSaved line.\n");
    await flushPromises();
    expect(editor.getText()).toContain("Typed while saving.");
    expect(body.visualDirty).toBe(true);
  });

  it("is clean after a save when nothing was typed meanwhile", async () => {
    const wrapper = await open("Some text.\n");
    const editor = await tiptapOf(wrapper);
    const body = bodyOf(wrapper);
    editor.commands.insertContentAt(editor.state.doc.content.size, { type: "paragraph", content: [{ type: "text", text: "Saved line." }] });
    const collected = await body.collect();
    expect(collected.ok).toBe(true);
    await body.rebase("Some text.\n\nSaved line.\n");
    await flushPromises();
    expect(editor.getText()).toContain("Saved line.");
    expect(body.visualDirty).toBe(false);
  });
});
