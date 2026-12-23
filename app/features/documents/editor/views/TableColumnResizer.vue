<script setup lang="ts">
import { COLUMN_WIDTH_MAX, COLUMN_WIDTH_MIN } from "#shared/documents/table-look";

// The line at a column's right edge (decision 0082): dragged with a pointer, moved with the arrow keys, and fitted to the
// text with a double click or Enter. It only says how far it moved; the table's view keeps the widths.

defineProps<{ column: number; width: number; left: number }>();
const emit = defineEmits<{
  /** How far the edge is from where the drag began. */
  drag: [delta: number];
  /** The drag is over: keep what it shows, or go back. */
  end: [keep: boolean];
  nudge: [delta: number];
  fit: [];
}>();

const STEP = 10;
const BIG_STEP = 50;
/** Pixels before a press becomes a drag: a press alone changes nothing. */
const DRAG_START = 2;
const from = ref<number | null>(null);
let dragging = false;
/** What had the focus before the press, usually the text. */
let focused: Element | null = null;

function start(event: PointerEvent) {
  if (event.button !== 0) return;
  from.value = event.clientX;
  dragging = false;
  const line = event.currentTarget as HTMLElement;
  line.setPointerCapture?.(event.pointerId);
  // Escape must come here during the drag, not to the text.
  focused = document.activeElement;
  line.focus({ preventScroll: true });
}

function move(event: PointerEvent) {
  if (from.value === null) return;
  const delta = event.clientX - from.value;
  dragging ||= Math.abs(delta) >= DRAG_START;
  if (dragging) emit("drag", delta);
}

function stop(keep: boolean) {
  if (from.value === null) return;
  from.value = null;
  emit("end", keep);
  // Back to the text, so the author can go on typing.
  if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
  focused = null;
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === "Tab") return;
  if (event.key === "Escape") stop(false);
  const step = event.shiftKey ? BIG_STEP : STEP;
  if (event.key === "ArrowLeft") emit("nudge", -step);
  else if (event.key === "ArrowRight") emit("nudge", step);
  else if (event.key === "Enter") emit("fit");
  else return;
  event.preventDefault();
}
</script>

<template>
  <!-- mousedown stays here: the editor would move the cursor. So do keys: Tab leaves the table, not to the next cell. -->
  <div
    class="group/resizer absolute inset-y-0 z-10 flex w-3 -translate-x-1/2 cursor-col-resize touch-none justify-center outline-none"
    role="separator"
    tabindex="0"
    aria-orientation="vertical"
    :aria-label="`Resize column ${column}`"
    :aria-valuenow="Math.round(width)"
    :aria-valuemin="COLUMN_WIDTH_MIN"
    :aria-valuemax="COLUMN_WIDTH_MAX"
    :style="{ left: `${left}px` }"
    data-testid="column-resizer"
    @mousedown.stop.prevent
    @pointerdown.stop="start"
    @pointermove="move"
    @pointerup="stop(true)"
    @pointercancel="stop(false)"
    @dblclick.stop="emit('fit')"
    @keydown.stop="onKeydown"
  >
    <span
      class="h-full w-0.5 transition-colors group-hover/resizer:bg-secondary group-focus-visible/resizer:bg-secondary motion-reduce:transition-none"
      :class="from === null ? '' : 'bg-secondary'"
    />
  </div>
</template>
