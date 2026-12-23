<script setup lang="ts">
import { closeHistory } from "@tiptap/pm/history";
import { NodeViewWrapper, nodeViewProps } from "@tiptap/vue-3";
import { IMAGE_WIDTH_MAX, IMAGE_WIDTH_MIN } from "#shared/documents";
import { problemsOf } from "~/features/documents/editor/block-problems";
import { IMAGE_UPLOADS, sourceDetails } from "~/features/documents/editor/image-uploads";
import type { Choice } from "~/features/documents/editor/image-uploads";
import { SELECTED_RING } from "~/features/documents/editor/selected";
import ImageSourcePicker from "./ImageSourcePicker.vue";

// An image (M17, decisions 0061 and 0063): an inline node, as Markdown has it, drawn as the learner sees it. Its actions
// sit in a bar on the picture and its size handles on the sides, shown on hover, focus or selection. Its description
// comes from the file's name or the found photo, so the author is never asked for one. Under it is its caption, the
// image's title (decision 0065): drawn as the lesson page draws it, and written here.

const props = defineProps(nodeViewProps);
const uploads = inject(IMAGE_UPLOADS, null);

const problems = computed(() => problemsOf(props.decorations));

const choosing = ref(false);
const replacing = ref(false);
const replaceError = ref("");

// Its size isn't known before it loads, so it holds the place of a usual photo (3:2) and fades in: the text under it
// hardly moves. An image the browser already has shows at once.
const image = useTemplateRef<HTMLImageElement>("image");
const loading = ref(true);
/** A table's column sets its picture's size, so there are no handles in one. */
const resizable = ref(false);

onMounted(() => {
  if (image.value?.complete) loading.value = false;
  // The view is put in the text just after it is drawn.
  void nextTick(() => {
    resizable.value = room() > 0 && !frame.value?.closest("td, th");
  });
});
watch(() => props.node.attrs.src, () => {
  loading.value = true;
});

// ---- Replace and Edit. The new picture is stored first; until then, and if it is refused, the old one stays.
const editing = ref(false);
const replaceButton = useTemplateRef<{ $el: HTMLElement }>("replaceButton");
const editButton = useTemplateRef<{ $el: HTMLElement }>("editButton");
const working = computed(() => replacing.value || editing.value);

/** Puts the stored picture in this one's place, in an undo step of its own. */
function change(attrs: Record<string, string | null>) {
  const pos = props.getPos();
  // The author may have deleted the picture meanwhile.
  if (pos === undefined) return;
  props.editor.commands.command(({ tr }) => {
    closeHistory(tr);
    for (const [name, value] of Object.entries(attrs)) tr.setNodeAttribute(pos, name, value);
    return true;
  });
}

/** It keeps the size. A file chosen with the button opens the picture editor first. */
async function replace(choice: Choice) {
  let [source] = choice.sources;
  choosing.value = false;
  if (!source || !uploads || working.value) return;
  if (choice.byButton && source instanceof File && uploads.edit) {
    const picture = await uploads.edit(source, { replacing: true, returnTo: replaceButton.value?.$el });
    if (!(picture instanceof File)) return;
    source = picture;
  }
  replacing.value = true;
  replaceError.value = "";
  const result = await uploads.upload(source);
  replacing.value = false;
  if (!result.ok) replaceError.value = result.message;
  else change({ src: result.src, ...sourceDetails(source) });
}

/** The stored picture, cropped or turned, becomes a new one: the description, its title and the width stay. */
async function edit() {
  if (!uploads?.edit || working.value) return;
  editing.value = true;
  replaceError.value = "";
  const picture = await uploads.edit({ src: String(props.node.attrs.src) }, { returnTo: editButton.value?.$el });
  if (picture instanceof File) {
    const result = await uploads.upload(picture);
    if (result.ok) change({ src: result.src });
    else replaceError.value = result.message;
  } else if (picture) replaceError.value = picture.message;
  editing.value = false;
}

/** The popover would focus its first tab; the button that chooses a file is what the author came for. */
const REPLACE_CONTENT = {
  align: "end" as const,
  onOpenAutoFocus: (event: Event) => {
    event.preventDefault();
    (event.target as HTMLElement).querySelector<HTMLElement>("[data-autofocus]")?.focus();
  },
};

// ---- The caption: one line of at most 300 characters (the catalog's rule for a title). It wraps as the learner's does.
const CAPTION_MAX = 300;
const caption = computed(() => String(props.node.attrs.title ?? ""));

function setCaption(text: string) {
  const pos = props.getPos();
  if (pos === undefined) return;
  const line = text.replace(/\s*[\r\n]+\s*/g, " ");
  props.editor.commands.command(({ tr }) => {
    tr.setNodeAttribute(pos, "title", line === "" ? null : line);
    return true;
  });
}

/** Back to the text, after the picture. */
function leaveCaption() {
  const pos = props.getPos();
  // The size comes from the document: `props.node` is a Vue proxy here, and says a picture isn't a leaf.
  const node = pos === undefined ? null : props.editor.state.doc.nodeAt(pos);
  if (node) props.editor.chain().focus().setTextSelection(pos! + node.nodeSize).run();
}

// ---- Size: a percentage of the text's width, so it fits a phone too. Dragging only draws; letting go changes the
// document once, so it is one undo step.
const HANDLES = [
  { side: "left", place: "left-0", grows: -1 },
  { side: "right", place: "right-0", grows: 1 },
] as const;
const KEY_STEP = 5;
const DRAG_STARTS_PX = 3;

const frame = useTemplateRef<HTMLElement>("frame");
const dragWidth = ref<number | null>(null);
const width = computed(() => dragWidth.value ?? (props.node.attrs.width == null ? null : Number(props.node.attrs.width)));
let drag: { x: number; from: number; room: number; grows: number } | null = null;

/** The width of the text the picture sits in. */
function room() {
  return frame.value?.closest("p, h2, h3, h4")?.clientWidth ?? 0;
}

function clampWidth(value: number) {
  return Math.min(IMAGE_WIDTH_MAX, Math.max(IMAGE_WIDTH_MIN, Math.round(value)));
}

function saveWidth(value: number | null) {
  const next = value === null ? null : String(value);
  const pos = props.getPos();
  if (pos === undefined || next === props.node.attrs.width) return;
  // An undo step of its own: undo joins changes made within half a second, and would take back the picture too.
  props.editor.commands.command(({ tr }) => {
    closeHistory(tr).setNodeAttribute(pos, "width", next);
    return true;
  });
}

function startDrag(options: { event: PointerEvent; grows: number }) {
  const { event, grows } = options;
  if (event.button !== 0 || !frame.value) return;
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  drag = { x: event.clientX, from: frame.value.offsetWidth, room: room(), grows };
}

function onDrag(event: PointerEvent) {
  if (!drag) return;
  const moved = event.clientX - drag.x;
  if (dragWidth.value === null && Math.abs(moved) < DRAG_STARTS_PX) return;
  dragWidth.value = clampWidth(((drag.from + moved * drag.grows) / drag.room) * 100);
}

function endDrag(options: { keep: boolean }) {
  if (options.keep && dragWidth.value !== null) saveWidth(dragWidth.value);
  drag = null;
  dragWidth.value = null;
}

function stepWidth(step: number) {
  if (!frame.value) return;
  saveWidth(clampWidth((width.value ?? (frame.value.offsetWidth / room()) * 100) + step));
}
</script>

<template>
  <NodeViewWrapper
    as="span"
    class="group/picture relative inline-block max-w-full align-top"
    :style="width === null ? undefined : { width: `${width}%` }"
  >
    <span
      ref="frame"
      class="group/image relative block min-h-12 min-w-36 max-w-full"
      :class="selected ? SELECTED_RING : ''"
      contenteditable="false"
      data-testid="image-view"
    >
      <span
        class="block"
        :class="loading ? ['aspect-3/2 max-w-full animate-pulse bg-elevated motion-reduce:animate-none', width === null ? 'w-120' : 'w-full'] : ''"
      >
        <img
          ref="image"
          :src="node.attrs.src"
          :alt="node.attrs.alt ?? ''"
          class="block h-auto max-w-full border border-default transition-opacity duration-300 motion-reduce:transition-none"
          :class="[loading ? 'opacity-0' : '', width === null ? '' : 'w-full']"
          @load="loading = false"
          @error="loading = false"
        >
      </span>

      <template v-if="resizable">
        <!-- One size, so one slider for the keyboard and screen readers; the left handle is for the mouse and touch. -->
        <span
          v-for="handle in HANDLES"
          :key="handle.side"
          class="absolute top-1/2 flex h-16 max-h-full w-5 -translate-y-1/2 cursor-ew-resize touch-none items-center justify-center outline-primary/50 transition-opacity focus-visible:outline-3 group-focus-within/image:opacity-100 group-hover/image:opacity-100 motion-reduce:transition-none"
          :class="[handle.place, selected || dragWidth !== null ? 'opacity-100' : 'opacity-0']"
          v-bind="handle.side === 'right'
            ? { 'role': 'slider', 'tabindex': 0, 'aria-label': 'Image width', 'aria-valuemin': IMAGE_WIDTH_MIN, 'aria-valuemax': IMAGE_WIDTH_MAX, 'aria-valuenow': width ?? IMAGE_WIDTH_MAX, 'aria-valuetext': width === null ? 'Original size' : `${width}%` }
            : { 'aria-hidden': true }"
          :data-testid="`image-resize-${handle.side}`"
          @mousedown.stop.prevent
          @pointerdown.stop="startDrag({ event: $event, grows: handle.grows })"
          @pointermove="onDrag"
          @pointerup="endDrag({ keep: true })"
          @pointercancel="endDrag({ keep: false })"
          @dblclick.stop.prevent="saveWidth(null)"
          @keydown.left.stop.prevent="stepWidth(-KEY_STEP)"
          @keydown.right.stop.prevent="stepWidth(KEY_STEP)"
        >
          <span class="h-12 max-h-full w-1.5 border border-inverted bg-default" />
        </span>
      </template>

      <span
        class="absolute top-2 right-2 flex border border-default bg-default transition-opacity group-focus-within/image:opacity-100 group-hover/image:opacity-100 motion-reduce:transition-none"
        :class="selected || choosing || working ? 'opacity-100' : 'opacity-0'"
        data-testid="image-actions"
      >
        <UPopover
          v-if="uploads"
          v-model:open="choosing"
          :content="REPLACE_CONTENT"
        >
          <UButton
            ref="replaceButton"
            color="neutral"
            variant="ghost"
            size="sm"
            label="Replace"
            :loading="replacing"
            :disabled="editing"
          />
          <template #content>
            <ImageSourcePicker
              name="Replace the image"
              @pick="replace"
            />
          </template>
        </UPopover>
        <UButton
          v-if="uploads?.edit"
          ref="editButton"
          color="neutral"
          variant="ghost"
          size="sm"
          label="Edit"
          :loading="editing"
          :disabled="working"
          data-testid="image-edit"
          @click="edit"
        />
        <UButton
          color="error"
          variant="ghost"
          size="sm"
          icon="i-lucide-trash-2"
          aria-label="Delete image"
          @click="deleteNode"
        />
      </span>
    </span>
    <!-- Empty, it floats in the space under the picture, so showing it on hover moves nothing. As wide as the picture
         (w-0 min-w-full), as on the lesson page. -->
    <span
      class="block w-0 min-w-full transition-opacity motion-reduce:transition-none"
      :class="caption ? 'mt-2' : [
        'absolute top-full left-0 z-10 pt-2 group-focus-within/picture:pointer-events-auto group-focus-within/picture:opacity-100 group-hover/picture:pointer-events-auto group-hover/picture:opacity-100',
        // Unseen, it takes no clicks: they are for the text under it.
        selected ? 'opacity-100' : 'pointer-events-none opacity-0',
      ]"
      contenteditable="false"
    >
      <AutoTextarea
        variant="none"
        :rows="1"
        :model-value="caption"
        :maxlength="CAPTION_MAX"
        class="w-full"
        :ui="{ base: 'resize-none p-0 text-sm font-normal text-muted' }"
        placeholder="Add a caption"
        aria-label="Caption"
        data-testid="image-caption"
        @keydown.enter.prevent="leaveCaption"
        @keydown.esc.prevent="leaveCaption"
        @update:model-value="setCaption(String($event))"
      />
    </span>
    <span
      aria-live="polite"
      contenteditable="false"
      data-testid="block-problems"
    >
      <span
        v-if="replaceError"
        class="mt-1 block text-xs text-error"
        data-testid="image-replace-error"
      >{{ replaceError }}</span>
      <span
        v-for="problem in problems"
        :key="problem"
        class="mt-1 block text-xs text-error"
        data-testid="block-problem"
      >{{ problem }}</span>
    </span>
  </NodeViewWrapper>
</template>
