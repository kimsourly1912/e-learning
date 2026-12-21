<script setup lang="ts">
import { VueNodeViewRenderer } from "@tiptap/vue-3";
import type { Editor, JSONContent } from "@tiptap/core";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { DropdownMenuItem, EditorToolbarItem } from "@nuxt/ui";
import { IMAGE_MIME_TYPES } from "#shared/courses";
import { EMBEDS_ALLOWED, AUTHOR_VIEW } from "~/features/documents/embeds";
import type { EditorProblem } from "./block-problems";
import { locateProblems } from "./block-problems";
import { moveTarget } from "./block-moves";
import type { MoveDirection } from "./block-moves";
import { editorBehaviour } from "./editor-behaviour";
import { componentElements, documentExtensions } from "./extensions";
import { normalizeDocument } from "./normalize-document";
import { documentToMarkdown } from "./open-document";
import { SLASH_ITEMS, slashItemContent } from "./slash-items";
import LinkDialog from "./LinkDialog.vue";
import CalloutView from "./views/CalloutView.vue";
import CodeBlockView from "./views/CodeBlockView.vue";
import ComponentView from "./views/ComponentView.vue";
import ImageView from "./views/ImageView.vue";
import ListItemView from "./views/ListItemView.vue";
import LockedBlockView from "./views/LockedBlockView.vue";
import TabsItemView from "./views/TabsItemView.vue";
import TabsView from "./views/TabsView.vue";
import VideoView from "./views/VideoView.vue";

// The visual lesson editor (M17, decision 0051): UEditor (TipTap 3) over the document schema built from the block
// catalog, with its slash menu, drag handle, bubble toolbar and our own node views. It only knows TipTap JSON; the
// Markdown comes out through `documentToMarkdown`, the one door that checks a save reads back as the same document.
// Nothing here is a rule: the server still checks every save, and what it refuses is shown on its block.

const props = defineProps<{
  /** The lesson as TipTap JSON, from `openDocument`. Read once: a different lesson needs a new editor (a key). */
  content: JSONContent;
  /** Uploads an image to this lesson and gives its address, or null when it was refused (the page tells the author). */
  uploadImage?: (file: File) => Promise<string | null>;
  /** Put the cursor at the start of the text when the editor opens. */
  autofocus?: boolean;
}>();

const emit = defineEmits<{
  /** The lesson is on the page, its blocks and the first screen's images included: the placeholder can go. */
  drawn: [];
}>();

provide(EMBEDS_ALLOWED, false);
provide(AUTHOR_VIEW, true);

// One node view per catalog component, ours for the callouts, tabs, video, code and image, the generic one for the rest.
const SPECIFIC_VIEWS = {
  note: CalloutView,
  tip: CalloutView,
  warning: CalloutView,
  caution: CalloutView,
  tabs: TabsView,
  tabsItem: TabsItemView,
  videoEmbed: VideoView,
  codeBlock: CodeBlockView,
  image: ImageView,
  listItem: ListItemView,
  lockedBlock: LockedBlockView,
} as const;
/**
 * TipTap re-draws a node view only when its node changes. A problem is a decoration on a node that did not change, so
 * the view is told to draw again whenever its decorations do (`updateProps`), and a different node type starts over.
 */
function redraw(update: { oldNode: ProseMirrorNode; newNode: ProseMirrorNode; updateProps: () => void }) {
  if (update.oldNode.type !== update.newNode.type) return false;
  update.updateProps();
  return true;
}

const views = Object.fromEntries(
  [...Object.entries(SPECIFIC_VIEWS), ...componentElements().filter((element) => !(element.node in SPECIFIC_VIEWS)).map((element) => [element.node, ComponentView] as const)].map(
    ([name, component]) => [name, VueNodeViewRenderer(component, { update: redraw })],
  ),
);

const notices = ref<string[]>([]);
const extensions = [...documentExtensions({ views }), ...editorBehaviour({ onProblems: (messages) => (notices.value = messages) })];

const editorBox = useTemplateRef<{ editor: Editor | undefined }>("editorBox");
const root = useTemplateRef<HTMLElement>("root");
const fileInput = useTemplateRef<HTMLInputElement>("fileInput");

function currentEditor() {
  const editor = editorBox.value?.editor;
  if (!editor) throw new Error("The editor isn't ready");
  return editor;
}

// ---- Unsaved changes: the editor's document compared with the one it opened (normalized, as a save writes it).
const DIRTY_DELAY_MS = 250;
const dirty = ref(false);
let baseline = "";
let dirtyTimer: ReturnType<typeof setTimeout> | undefined;

function snapshot(doc: JSONContent) {
  return JSON.stringify(normalizeDocument({ doc }));
}

/** The document as a save would write it, now. */
function current() {
  return snapshot(currentEditor().getJSON());
}

/** Moves the "saved" mark to a document (as `snapshotOf` gives it): what differs from it counts as unsaved. */
function setBaseline(saved: string) {
  baseline = saved;
  dirty.value = current() !== baseline;
}

function markClean() {
  setBaseline(current());
}

/** The exact answer now, for a save or a switch right after typing (the flag above trails the typing by a moment). */
function isDirty() {
  clearTimeout(dirtyTimer);
  dirty.value = current() !== baseline;
  return dirty.value;
}

function checkDirty() {
  clearTimeout(dirtyTimer);
  dirtyTimer = setTimeout(() => {
    dirty.value = current() !== baseline;
  }, DIRTY_DELAY_MS);
}

/** How long the first screen's images may hold back the text. A slower one shows its own placeholder. */
const IMAGE_WAIT_MS = 600;

/** TipTap puts the text on the page a tick after the editor exists, then adds the blocks that have a view of their own. */
async function announceDrawn() {
  await nextTick();
  await new Promise((resolve) => setTimeout(resolve));
  const images = [...(root.value?.querySelectorAll<HTMLImageElement>("[data-testid=image-view] img") ?? [])];
  const pending = images.filter((image) => !image.complete && image.getBoundingClientRect().top < window.innerHeight);
  if (pending.length > 0) {
    await Promise.race([
      // A broken image is as settled as a loaded one.
      Promise.allSettled(pending.map((image) => image.decode())),
      new Promise((resolve) => setTimeout(resolve, IMAGE_WAIT_MS)),
    ]);
  }
  emit("drawn");
}

watch(
  () => editorBox.value?.editor,
  (editor) => {
    if (editor) void announceDrawn();
    if (editor && baseline === "") markClean();
    // Focused once the editor exists (TipTap's own `autofocus` option runs before the box is drawn).
    if (editor && props.autofocus) editor.commands.focus("start", { scrollIntoView: false });
  },
  { immediate: true },
);
onBeforeUnmount(() => clearTimeout(dirtyTimer));

// ---- Problems: on their block (decorations the node views read), and what has no block in the list below.
const listed = ref<string[]>([]);

function showProblems(problems: EditorProblem[]) {
  const editor = currentEditor();
  const { located } = locateProblems({ doc: editor.state.doc, problems });
  editor.commands.setBlockProblems(located);
  listed.value = problems.map((problem) => problem.message);
}

function clearProblems() {
  currentEditor().commands.setBlockProblems([]);
  listed.value = [];
  notices.value = [];
}

async function toMarkdown() {
  clearProblems();
  const result = await documentToMarkdown({ doc: currentEditor().getJSON() });
  if (!result.ok) {
    showProblems(result.problems.map((problem) => ({ message: `Can't save yet: ${problem}.`, block: result.block })));
  }
  return result;
}

function replace(content: JSONContent) {
  currentEditor().commands.setContent(content, { emitUpdate: false });
  clearProblems();
  markClean();
}

function snapshotOf(content: JSONContent) {
  return snapshot(content);
}

defineExpose({ dirty, isDirty, toMarkdown, showProblems, clearProblems, replace, current, snapshotOf, setBaseline });

// ---- Slash menu, Insert menu: the same items, from the block catalog.
const contents = new Map<string, JSONContent[]>();

// A snippet that doesn't convert has a test of its own (guards.test.ts), so a failure here only leaves its item empty.
onMounted(async () => {
  await Promise.all(
    SLASH_ITEMS.map(async (item) => {
      contents.set(item.id, (await slashItemContent(item)).content);
    }),
  );
});

const insertable = SLASH_ITEMS.filter((item) => item.id !== "image" || props.uploadImage !== undefined);
const slashItems = insertable.map((item) => ({ kind: "insertBlock", id: item.id, label: item.label, icon: item.icon, keywords: [...item.keywords] }));

function chooseImage() {
  fileInput.value?.click();
}

async function onImagePicked(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file || !props.uploadImage) return;
  const src = await props.uploadImage(file);
  if (!src) return;
  currentEditor().chain().focus().insertContent({ type: "image", attrs: { src, alt: "" } }).run();
  await nextTick();
  // The description is required, so the cursor goes there: the first image field that is still empty.
  const empty = [...(root.value?.querySelectorAll<HTMLInputElement>("[data-testid=prop-alt] input, input[data-testid=prop-alt]") ?? [])].find((field) => field.value === "");
  empty?.focus();
}

// ---- The link box (a modal, not the browser's prompt).
const linkOpen = ref(false);
const linkHref = ref("");
const linkActive = ref(false);

function openLinkBox(editor: Editor) {
  linkHref.value = String(editor.getAttributes("link").href ?? "");
  linkActive.value = editor.isActive("link");
  linkOpen.value = true;
}

function applyLink(href: string) {
  currentEditor().chain().focus().extendMarkRange("link").setLink({ href }).run();
}

function removeLink() {
  currentEditor().chain().focus().extendMarkRange("link").unsetLink().run();
}

// Our handlers, next to Nuxt UI's: insertBlock for the menus, link to open the box.
const handlers = {
  insertBlock: {
    canExecute: () => true,
    execute: (editor: Editor, item: { id: string }) => {
      if (item.id === "image") {
        chooseImage();
        return editor.chain();
      }
      const content = contents.get(item.id);
      return content ? editor.chain().focus().insertContent(content) : editor.chain();
    },
    isActive: () => false,
  },
  link: {
    canExecute: (editor: Editor) => editor.can().setLink({ href: "https://example.com" }) || editor.can().unsetLink(),
    execute: (editor: Editor) => {
      openLinkBox(editor);
      return editor.chain();
    },
    isActive: (editor: Editor) => editor.isActive("link"),
    isDisabled: (editor: Editor) => editor.state.selection.empty && !editor.isActive("link"),
  },
};

const toolbarItems: EditorToolbarItem[][] = [
  [
    { kind: "undo", icon: "i-lucide-undo-2", tooltip: { text: "Undo" } },
    { kind: "redo", icon: "i-lucide-redo-2", tooltip: { text: "Redo" } },
  ],
  [
    {
      label: "Insert",
      icon: "i-lucide-plus",
      trailingIcon: "i-lucide-chevron-down",
      variant: "outline",
      items: slashItems.map(({ kind, id, label, icon }) => ({ kind, id, label, icon })),
    },
  ],
];

const bubbleItems: EditorToolbarItem[][] = [
  [
    { kind: "mark", mark: "bold", icon: "i-lucide-bold", tooltip: { text: "Bold" } },
    { kind: "mark", mark: "italic", icon: "i-lucide-italic", tooltip: { text: "Italic" } },
    { kind: "mark", mark: "strike", icon: "i-lucide-strikethrough", tooltip: { text: "Strikethrough" } },
    { kind: "mark", mark: "code", icon: "i-lucide-code", tooltip: { text: "Code" } },
  ],
  [{ kind: "link", icon: "i-lucide-link", tooltip: { text: "Link" } }],
  [
    { kind: "heading", level: 2, icon: "i-lucide-heading-2", tooltip: { text: "Heading 2" } },
    { kind: "heading", level: 3, icon: "i-lucide-heading-3", tooltip: { text: "Heading 3" } },
    { kind: "heading", level: 4, icon: "i-lucide-heading-4", tooltip: { text: "Heading 4" } },
  ],
];

// ---- The drag handle: drag to move; its menu moves (also Alt+Shift+Up and Down, see block-moves.ts), duplicates and deletes.
const selectedNode = ref<{ pos: number } | null>(null);

function blockMenu(options: { editor: Editor }): DropdownMenuItem[][] {
  const { editor } = options;
  const pos = selectedNode.value?.pos;
  if (pos === undefined) return [];
  return [
    [
      { label: "Move up", icon: "i-lucide-arrow-up", kbds: ["alt", "shift", "arrowup"], onSelect: () => move({ editor, pos, direction: "up" }) },
      { label: "Move down", icon: "i-lucide-arrow-down", kbds: ["alt", "shift", "arrowdown"], onSelect: () => move({ editor, pos, direction: "down" }) },
      { label: "Duplicate", icon: "i-lucide-copy", onSelect: () => duplicate({ editor, pos }) },
    ],
    [{ label: "Delete", icon: "i-lucide-trash-2", color: "error", onSelect: () => remove({ editor, pos }) }],
  ];
}

function move(options: { editor: Editor; pos: number; direction: MoveDirection }) {
  const { editor, pos, direction } = options;
  const target = moveTarget({ doc: editor.state.doc, pos, direction });
  if (target === null || !editor.chain().focus().moveBlock({ direction, pos }).run()) return;
  // The handle reports only a node it hasn't seen, and the moved block is the same node: its new place is set here, so
  // the menu's next action acts on it and not on the block that took its old place.
  selectedNode.value = { pos: target };
}

function duplicate(options: { editor: Editor; pos: number }) {
  const { editor, pos } = options;
  const node = editor.state.doc.nodeAt(pos);
  if (node) editor.chain().focus().insertContentAt(pos + node.nodeSize, node.toJSON()).run();
}

function remove(options: { editor: Editor; pos: number }) {
  const { editor, pos } = options;
  const node = editor.state.doc.nodeAt(pos);
  if (node) editor.chain().focus().deleteRange({ from: pos, to: pos + node.nodeSize }).run();
}
</script>

<template>
  <div
    ref="root"
    class="space-y-3"
    data-testid="visual-editor-box"
  >
    <!-- The height and padding are on the editable element itself, so a click anywhere in the box puts the cursor in the
         text. -->
    <UEditor
      ref="editorBox"
      v-slot="{ editor }"
      :model-value="content"
      content-type="json"
      :starter-kit="false"
      :image="false"
      :mention="false"
      :extensions="extensions"
      :handlers="handlers"
      placeholder="Type / to add a block"
      class="border border-default bg-default"
      :ui="{ base: 'min-h-96 px-8 py-4 outline-none sm:px-10 [&_code]:inline' }"
      role="textbox"
      aria-multiline="true"
      aria-label="Lesson content"
      data-testid="visual-editor"
      @update:model-value="checkDirty"
    >
      <div class="flex flex-wrap items-center justify-between gap-1 border-b border-default px-2 py-1">
        <UEditorToolbar
          :editor="editor"
          :items="toolbarItems"
        />
      </div>
      <UEditorToolbar
        :editor="editor"
        :items="bubbleItems"
        layout="bubble"
        class="border border-default bg-default"
        :ui="{ root: 'z-20' }"
      />
      <UEditorSuggestionMenu
        :editor="editor"
        :items="slashItems"
        :filter-fields="['label', 'keywords']"
      />
      <UEditorDragHandle
        v-slot="{ ui }"
        :editor="editor"
        @node-change="selectedNode = $event"
      >
        <UDropdownMenu
          :items="blockMenu({ editor })"
          :modal="false"
          :content="{ side: 'left' }"
          @update:open="editor.chain().setMeta('lockDragHandle', $event).run()"
        >
          <UButton
            color="neutral"
            variant="ghost"
            size="sm"
            icon="i-lucide-grip-vertical"
            aria-label="Move or change this block"
            :class="ui.handle()"
            data-testid="block-handle"
          />
        </UDropdownMenu>
      </UEditorDragHandle>
      <LinkDialog
        v-model:open="linkOpen"
        :href="linkHref"
        :has-link="linkActive"
        @apply="applyLink"
        @remove="removeLink"
      />
    </UEditor>

    <input
      v-if="uploadImage"
      ref="fileInput"
      type="file"
      class="sr-only"
      tabindex="-1"
      aria-hidden="true"
      :accept="IMAGE_MIME_TYPES.join(',')"
      data-testid="visual-image-input"
      @change="onImagePicked"
    >

    <!-- Polite: the author is still editing, so these are read out at the next pause and never cut in. Each block with a
         view of its own shows its problems in a live region on the block; this list has every one, so a block that is
         only outlined (a paragraph, a table) still has its reason in text. -->
    <div
      aria-live="polite"
      class="space-y-2"
      data-testid="visual-status"
    >
      <UAlert
        v-if="listed.length > 0"
        color="error"
        variant="subtle"
        :title="`${listed.length} ${listed.length === 1 ? 'thing' : 'things'} to fix before this can be saved`"
        data-testid="visual-problems"
      >
        <template #description>
          <ul class="mt-1 list-disc space-y-1 pl-5">
            <li
              v-for="message in listed"
              :key="message"
              data-testid="visual-problem"
            >
              {{ message }}
            </li>
          </ul>
        </template>
      </UAlert>
      <UAlert
        v-if="notices.length > 0"
        color="warning"
        variant="subtle"
        title="Pasted text"
        data-testid="visual-notice"
      >
        <template #description>
          <ul class="mt-1 list-disc space-y-1 pl-5">
            <li
              v-for="message in notices"
              :key="message"
            >
              {{ message }}
            </li>
          </ul>
        </template>
      </UAlert>
    </div>
  </div>
</template>
