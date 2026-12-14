<script setup lang="ts">
import type { EditorToolbarItem } from "@nuxt/ui";
import { IMAGE_MIME_TYPES } from "#shared/courses";
import type { DocumentJson } from "#shared/courses";
import { useRpc } from "~/utils/rpc";
import FilePickButton from "./FilePickButton.vue";
import { useAuthorErrors } from "./useAuthorErrors";

// Rich text for document lessons, saved as editor JSON. The toolbar offers only what the server keeps (decision
// 0017): headings, bold, italic, underline, strike, code, links, lists, quotes, code blocks, rules and images
// uploaded for this lesson. Anything else pasted in is dropped by the server on save.

const props = defineProps<{ lessonId: string }>();
const model = defineModel<DocumentJson | null>({ required: true });
const { report } = useAuthorErrors();
const uploading = ref(false);

const items: EditorToolbarItem[][] = [
  [
    { kind: "heading", level: 2, icon: "i-lucide-heading-2", "aria-label": "Heading" },
    { kind: "heading", level: 3, icon: "i-lucide-heading-3", "aria-label": "Subheading" },
  ],
  [
    { kind: "mark", mark: "bold", icon: "i-lucide-bold", "aria-label": "Bold" },
    { kind: "mark", mark: "italic", icon: "i-lucide-italic", "aria-label": "Italic" },
    { kind: "mark", mark: "underline", icon: "i-lucide-underline", "aria-label": "Underline" },
    { kind: "mark", mark: "strike", icon: "i-lucide-strikethrough", "aria-label": "Strikethrough" },
    { kind: "mark", mark: "code", icon: "i-lucide-code", "aria-label": "Code" },
    { kind: "link", icon: "i-lucide-link", "aria-label": "Link" },
  ],
  [
    { kind: "bulletList", icon: "i-lucide-list", "aria-label": "Bulleted list" },
    { kind: "orderedList", icon: "i-lucide-list-ordered", "aria-label": "Numbered list" },
    { kind: "blockquote", icon: "i-lucide-text-quote", "aria-label": "Quote" },
    { kind: "codeBlock", icon: "i-lucide-square-code", "aria-label": "Code block" },
    { kind: "horizontalRule", icon: "i-lucide-separator-horizontal", "aria-label": "Divider" },
  ],
  [
    { kind: "undo", icon: "i-lucide-undo", "aria-label": "Undo" },
    { kind: "redo", icon: "i-lucide-redo", "aria-label": "Redo" },
  ],
];

interface ImageEditor {
  chain: () => { focus: () => { setImage: (attrs: { src: string; alt?: string }) => { run: () => boolean } } };
}

async function insertImage(editor: ImageEditor, file: File) {
  uploading.value = true;
  try {
    const { src } = await useRpc().lesson.uploadImage({ id: props.lessonId, file });
    editor.chain().focus().setImage({ src, alt: "" }).run();
  } catch (error) {
    await report(error);
  } finally {
    uploading.value = false;
  }
}
</script>

<template>
  <UEditor
    v-slot="{ editor }"
    v-model="model"
    content-type="json"
    :mention="false"
    placeholder="Write the lesson…"
    class="min-h-80 rounded-md border border-default"
  >
    <div class="flex flex-wrap items-center gap-2 border-b border-default p-2">
      <UEditorToolbar
        :editor="editor"
        :items="items"
      />
      <FilePickButton
        label="Image"
        icon="i-lucide-image"
        :accept="IMAGE_MIME_TYPES.join(',')"
        :loading="uploading"
        @pick="(file) => insertImage(editor as unknown as ImageEditor, file)"
      />
    </div>
  </UEditor>
</template>
