import { mountSuspended } from "@nuxt/test-utils/runtime";
import type { Editor } from "@tiptap/core";
import { flushPromises } from "@vue/test-utils";
import { vi } from "vitest";
import { defineComponent, h } from "vue";
import { UApp } from "#components";
import VisualEditor from "~/features/documents/editor/VisualEditor.vue";
import { openDocument } from "~/features/documents/editor/open-document";

/** The real visual editor with a lesson's Markdown, on the page, its own views drawn. */
export async function mountEditor(markdown: string) {
  const opened = await openDocument({ markdown });
  if (!opened.ok || opened.locked > 0) throw new Error("didn't open");
  // Inside UApp, as in the app: the toolbar's tooltips need it.
  const host = defineComponent({ setup: () => () => h(UApp, null, { default: () => h(VisualEditor, { content: opened.content }) }) });
  const wrapper = await mountSuspended(host, { attachTo: document.body });
  // TipTap puts itself on its editable element.
  const editor = () => (document.body.querySelector(".tiptap") as unknown as { editor: Editor }).editor;
  await vi.waitFor(() => {
    if (!wrapper.find("[data-node-view-wrapper]").exists()) throw new Error("no views yet");
  });
  await flushPromises();
  return { wrapper, editor: editor() };
}

interface TextAtOptions {
  editor: Editor;
  words: string;
}

/** Where the first text with these words starts. */
export function textAt(options: TextAtOptions) {
  const { editor, words } = options;
  let found = -1;
  editor.state.doc.descendants((node, pos) => {
    if (found === -1 && node.isText && node.text!.includes(words)) found = pos;
  });
  if (found === -1) throw new Error(`No text "${words}"`);
  return found;
}
