<script setup lang="ts">
import { VueNodeViewRenderer } from "@tiptap/vue-3";
import type { Editor, JSONContent } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import type { EditorState } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import type { EditorToolbarItem } from "@nuxt/ui";
import { IMAGE_MIME_TYPES } from "#shared/courses";
import { EMBEDS_ALLOWED, AUTHOR_VIEW } from "~/features/documents/utils/embeds";
import type { EditorProblem } from "./block-problems";
import { locateProblems } from "./block-problems";
import { editorBehaviour } from "./editor-behaviour";
import { componentElements, documentExtensions } from "./extensions";
import { IMAGE_UPLOADS, finishImageBox, imageBoxes, imageFiles, insertImageBoxes, sourceDetails, sourceName } from "./image-uploads";
import type { EditPicture, ImageSource, ImageUploadState, SearchPhotos, UploadImage } from "./image-uploads";
import { normalizeDocument } from "./normalize-document";
import { documentToMarkdown } from "./open-document";
import { SLASH_ITEMS, selectInserted, slashItemContent, toolbarGroups } from "./slash-items";
import BlockHandle from "./BlockHandle.vue";
import LinkDialog from "./LinkDialog.vue";
import CalloutView from "./views/CalloutView.vue";
import CodeBlockView from "./views/CodeBlockView.vue";
import CodeGroupView from "./views/CodeGroupView.vue";
import CollapsibleView from "./views/CollapsibleView.vue";
import ComponentView from "./views/ComponentView.vue";
import ImageUploadView from "./views/ImageUploadView.vue";
import ImageView from "./views/ImageView.vue";
import ListItemView from "./views/ListItemView.vue";
import LockedBlockView from "./views/LockedBlockView.vue";
import PromptView from "./views/PromptView.vue";
import StepsView from "./views/StepsView.vue";
import TableBlockView from "./views/TableBlockView.vue";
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
  /** Stores a picture for this lesson, from a file or a link, and gives its address or why it was refused. */
  uploadImage?: UploadImage;
  /** Lets the author crop a picture before it is stored, or one already in the lesson. */
  editPicture?: EditPicture;
  /** Finds free photos to add (decision 0062). */
  searchPhotos?: SearchPhotos;
  /** Put the cursor at the start of the text when the editor opens. */
  autofocus?: boolean;
}>();

const emit = defineEmits<{
  /** The lesson is on the page, its blocks and the first screen's images included: the placeholder can go. */
  drawn: [];
}>();

provide(EMBEDS_ALLOWED, false);
provide(AUTHOR_VIEW, true);

// Every block is drawn as learners see it (M25); a catalog component with no view of ours gets the generic one.
const SPECIFIC_VIEWS = {
  note: CalloutView,
  tip: CalloutView,
  warning: CalloutView,
  caution: CalloutView,
  tabs: TabsView,
  tabsItem: TabsItemView,
  codeGroup: CodeGroupView,
  steps: StepsView,
  prompt: PromptView,
  collapsible: CollapsibleView,
  videoEmbed: VideoView,
  codeBlock: CodeBlockView,
  table: TableBlockView,
  image: ImageView,
  imageUpload: ImageUploadView,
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
    // A table's text goes in its `tbody`, which the view's template provides.
    ([name, component]) => [name, VueNodeViewRenderer(component, { update: redraw, contentDOMElementTag: name === "table" ? "tbody" : undefined })],
  ),
);

const notices = ref<string[]>([]);
const extensions = [
  ...documentExtensions({ views }),
  ...editorBehaviour({ onProblems: (messages) => (notices.value = messages) }),
  ...(props.uploadImage ? [imageFiles({ onFiles: ({ files, pos }) => addImages({ pos, sources: files }) })] : []),
];

const editorBox = useTemplateRef<{ editor: Editor | undefined }>("editorBox");
const root = useTemplateRef<HTMLElement>("root");
const fileInput = useTemplateRef<HTMLInputElement>("fileInput");

function currentEditor() {
  const editor = editorBox.value?.editor;
  if (!editor) throw new Error("The editor isn't ready");
  return editor;
}

// ---- Pictures on their way (image-uploads.ts): each is a box in the text until it is stored.
const uploadStates = reactive(new Map<string, ImageUploadState>());
const openId = ref<string | null>(null);

async function send(options: { id: string; source: ImageSource }) {
  const { id, source } = options;
  if (!props.uploadImage) return;
  uploadStates.set(id, { status: "uploading", name: sourceName(source) });
  const result = await props.uploadImage(source);
  if (!result.ok) {
    uploadStates.set(id, { status: "failed", name: sourceName(source), message: result.message, retry: result.retry, source });
    return;
  }
  // The author may have left the lesson meanwhile.
  editorBox.value?.editor?.commands.command(({ tr }) => {
    finishImageBox({ tr, id, src: result.src, details: sourceDetails(source) });
    return true;
  });
  uploadStates.delete(id);
}

/** Adds a box per picture and sends them. */
function addImages(options: { pos: number; sources: readonly ImageSource[] }) {
  const { pos, sources } = options;
  const boxes = sources.map((source) => ({ id: crypto.randomUUID(), source }));
  currentEditor().commands.command(({ tr }) => {
    insertImageBoxes({ tr, pos, ids: boxes.map((box) => box.id) });
    return true;
  });
  for (const box of boxes) void send(box);
}

if (props.uploadImage) {
  provide(IMAGE_UPLOADS, {
    upload: props.uploadImage,
    edit: props.editPicture,
    searchPhotos: props.searchPhotos,
    states: uploadStates,
    openId,
    fill({ id, sources }) {
      const [first, ...others] = sources;
      if (!first) return;
      const [box] = imageBoxes({ doc: currentEditor().state.doc, id });
      if (box && others.length > 0) addImages({ pos: box.to, sources: others });
      void send({ id, source: first });
    },
  });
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

// ---- Slash menu and toolbar dropdowns: the same items, from the block catalog.
const contents = new Map<string, JSONContent[]>();

// A snippet that doesn't convert has a test of its own (guards.test.ts), so a failure here only leaves its item empty.
onMounted(async () => {
  await Promise.all(
    SLASH_ITEMS.map(async (item) => {
      contents.set(item.id, (await slashItemContent(item)).content);
    }),
  );
});

/** Nuxt UI's editor has no table styles: the grid of the lesson page's table. */
const TABLE_CLASSES =
  "[&_table]:w-full [&_table]:table-fixed [&_table]:border-collapse [&_:is(th,td)]:border [&_:is(th,td)]:border-muted [&_:is(th,td)]:px-4 [&_:is(th,td)]:py-3 [&_:is(th,td)]:align-top [&_:is(th,td)]:text-sm [&_th]:text-start [&_th]:font-semibold [&_.selectedCell]:bg-primary/10 [&_[data-align=left]]:text-start [&_[data-align=center]]:text-center [&_[data-align=right]]:text-end";

/** The space around headings, rules and the paragraphs of quotes and spaced lists, as the lesson page's prose has it. */
const TEXT_CLASSES =
  "[&_h2]:mt-12 [&_h2]:mb-6 [&_h3]:mt-8 [&_h3]:mb-3 [&_h4]:mt-6 [&_h4]:mb-2 [&_hr]:my-12 [&_blockquote>p+p]:mt-5 [&_li>p+p]:mt-5 [&_[data-tight=false]>li>p]:my-5";

/**
 * Nuxt UI's editor styles every `pre` and `code` itself. A code block and a diagram look as they do on the lesson page
 * (decision 0064), so these win over it (one more class or attribute than its selectors).
 */
const CODE_CLASSES =
  "[&_pre.shiki-code]:m-0 [&_pre.shiki-code]:border-0 [&_pre.shiki-code]:bg-transparent [&_pre.shiki-code]:p-4 [&_pre.shiki-code]:whitespace-pre [&_pre.shiki-code]:wrap-normal [&_pre.shiki-code_code]:font-normal [&_[data-testid=mermaid]>pre]:border-default [&_[data-testid=mermaid]>pre]:bg-default [&_[data-testid=mermaid]>pre]:p-4";

/**
 * No box: the text sits on the page as a lesson does. The left padding holds the block handle, the bottom one the toolbar.
 */
const EDITOR_UI = {
  base: ["min-h-96 px-0 pt-4 pb-14 outline-none sm:ps-16 sm:pe-8 [&_code]:inline", TEXT_CLASSES, TABLE_CLASSES, CODE_CLASSES],
};

/** Room the sticky page header and the floating toolbar take: the line with the cursor is never scrolled under either. */
const CLEARANCE = { top: 80, right: 0, bottom: 64, left: 0 };
const CURSOR_KEYS = new Set(["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"]);
const editorProps = {
  scrollMargin: CLEARANCE,
  scrollThreshold: CLEARANCE,
  handleDOMEvents: {
    // The browser moves the cursor itself and knows nothing of the toolbar over the page.
    keyup: (view: EditorView, event: KeyboardEvent) => {
      if (CURSOR_KEYS.has(event.key)) view.dispatch(view.state.tr.scrollIntoView());
      return false;
    },
  },
};

/** What the cursor's empty line says: an empty heading says which one it is, as nothing else shows it. */
function emptyLineHint(options: { node: ProseMirrorNode }) {
  const { node } = options;
  return node.type.name === "heading" ? `Heading ${node.attrs.level}` : "Type / to add a block";
}

const insertable = SLASH_ITEMS.filter((item) => item.id !== "image" || props.uploadImage !== undefined);
const slashItems = insertable.map((item) => ({ kind: "insertBlock", id: item.id, label: item.label, icon: item.icon, keywords: [...item.keywords] }));

const toast = useToast();

/** A table cell holds one line, so it takes no box: the picture goes straight into the cell's text. */
function chooseCellImage() {
  fileInput.value?.click();
}

async function onCellImagePicked(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file || !props.uploadImage) return;
  const picture = props.editPicture ? await props.editPicture(file, { returnTo: currentEditor().view.dom }) : file;
  // Cancelled: the cell stays as it was.
  if (!(picture instanceof File)) return;
  const result = await props.uploadImage(picture);
  if (result.ok) editorBox.value?.editor?.chain().focus().insertContent({ type: "image", attrs: { src: result.src, ...sourceDetails(picture) } }).run();
  else toast.add({ title: result.message, color: "error" });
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
        if (editor.isActive("tableCell") || editor.isActive("tableHeader")) {
          chooseCellImage();
          return editor.chain();
        }
        const id = crypto.randomUUID();
        openId.value = id;
        return editor.chain().focus().command(({ tr }) => {
          insertImageBoxes({ tr, pos: tr.selection.from, ids: [id] });
          return true;
        });
      }
      const content = contents.get(item.id);
      if (!content) return editor.chain();
      return editor.chain().focus().insertContent(content).command(({ tr }) => {
        selectInserted(tr);
        return true;
      });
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
    // One dropdown per kind of block. In a narrow editor only their icons show; the name stays for screen readers and in
    // the tooltip.
    ...toolbarGroups(insertable).map((group) => ({
      label: group.label,
      icon: group.icon,
      trailingIcon: "i-lucide-chevron-down",
      tooltip: { text: group.label },
      content: { side: "top" as const },
      ui: { base: "@max-2xl:px-1.5", label: "@max-2xl:sr-only", trailingIcon: "@max-2xl:hidden" },
      items: group.items.map(({ id, label, icon }) => ({ kind: "insertBlock", id, label, icon })),
    })),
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

/** The bubble toolbar changes text, so it shows for selected text only, not for a picture or another whole block. */
function showsBubble(options: { view: EditorView; state: EditorState; element: HTMLElement }) {
  const { view, state, element } = options;
  const { selection, doc } = state;
  if (selection instanceof NodeSelection || doc.textBetween(selection.from, selection.to).trim() === "") return false;
  return view.editable && (view.hasFocus() || element.contains(document.activeElement));
}
</script>

<template>
  <div
    ref="root"
    class="space-y-3"
    data-testid="visual-editor-box"
  >
    <!-- The height and padding are on the editable element itself, so a click anywhere in the area puts the cursor in the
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
      :editor-props="editorProps"
      :placeholder="{ placeholder: emptyLineHint }"
      class="flex flex-col"
      :ui="EDITOR_UI"
      role="textbox"
      aria-multiline="true"
      aria-label="Lesson content"
      data-testid="visual-editor"
      @update:model-value="checkDirty"
    >
      <!-- The toolbar floats at the bottom of the editor's own column, over the text's bottom padding. Drawn last, but
           first in the page, so Shift+Tab from the text reaches it. -->
      <div
        class="@container pointer-events-none sticky bottom-3 z-20 order-last -mt-12 mb-3 flex justify-center"
        data-testid="editor-toolbar"
      >
        <UEditorToolbar
          :editor="editor"
          :items="toolbarItems"
          class="pointer-events-auto max-w-full flex-wrap justify-center rounded-full border border-default bg-default px-3 py-1"
        />
      </div>
      <UEditorToolbar
        :editor="editor"
        :items="bubbleItems"
        layout="bubble"
        :should-show="showsBubble"
        class="border border-default bg-default"
        :ui="{ root: 'z-20' }"
      />
      <UEditorSuggestionMenu
        :editor="editor"
        :items="slashItems"
        :filter-fields="['label', 'keywords']"
      />
      <BlockHandle :editor="editor" />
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
      @change="onCellImagePicked"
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
