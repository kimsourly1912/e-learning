<script setup lang="ts">
import { useElementSize } from "@vueuse/core";
import { firstView, fitView, settle, zoomAt } from "~/features/documents/utils/pan-zoom";
import type { Point, View } from "~/features/documents/utils/pan-zoom";

// A lesson's diagram in a big dialog. The wheel, a pinch, a double click, the buttons and + and - zoom; a drag and
// the arrow keys move it. It shows a copy of Mermaid's own sanitized SVG.

const props = defineProps<{
  source: string;
  /** Gives the drawing that is on the page now. */
  drawing: () => SVGSVGElement | null | undefined;
}>();

const open = defineModel<boolean>("open", { required: true });

const STEP = 1.25;
const ARROW_PX = 80;

const stage = useTemplateRef<HTMLElement>("stage");
const { width, height } = useElementSize(stage);
const size = ref({ width: 0, height: 0 });
const view = ref<View | null>(null);
const frame = computed(() => ({ box: { width: width.value, height: height.value }, drawing: size.value }));
const ready = computed(() => width.value > 0 && height.value > 0 && size.value.width > 0 && size.value.height > 0);
const percent = computed(() => `${Math.round((view.value?.scale ?? 1) * 100)}%`);

/** Puts the copy in the dialog at the size the diagram was drawn (its viewBox). */
function putCopy(element: unknown) {
  if (!(element instanceof HTMLElement) || element.firstChild) return;
  const drawing = props.drawing();
  if (!drawing) return;
  const copy = drawing.cloneNode(true) as SVGSVGElement;
  const [, , drawnWidth = 0, drawnHeight = 0] = (drawing.getAttribute("viewBox") ?? "").split(/[\s,]+/).map(Number);
  copy.setAttribute("width", String(drawnWidth));
  copy.setAttribute("height", String(drawnHeight));
  copy.style.maxWidth = "none";
  copy.style.display = "block";
  element.replaceChildren(copy);
  size.value = { width: drawnWidth, height: drawnHeight };
}

watch(open, () => {
  view.value = null;
  fingers.clear();
});
// The first size of the box sets the first view; a turned phone or a resized window keeps the zoom.
watch([ready, width, height], () => {
  if (ready.value) view.value = view.value ? settle({ frame: frame.value, view: view.value }) : firstView(frame.value);
});

function zoom(options: { factor: number; at?: Point }) {
  const { factor, at = { x: width.value / 2, y: height.value / 2 } } = options;
  if (view.value) view.value = zoomAt({ frame: frame.value, view: view.value, factor, at });
}

function move(by: Point) {
  if (view.value) view.value = settle({ frame: frame.value, view: { ...view.value, x: view.value.x + by.x, y: view.value.y + by.y } });
}

function fit() {
  if (ready.value) view.value = fitView(frame.value);
}

function pointOf(event: MouseEvent): Point {
  const box = stage.value?.getBoundingClientRect();
  return { x: event.clientX - (box?.left ?? 0), y: event.clientY - (box?.top ?? 0) };
}

function onWheel(event: WheelEvent) {
  // Some mice count in lines, not px. A pinch on a trackpad comes as small steps with ctrl held.
  const px = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * 33 : event.deltaY;
  const steps = Math.min(Math.max(px, -100), 100);
  zoom({ factor: Math.exp(-steps * (event.ctrlKey ? 0.01 : 0.002)), at: pointOf(event) });
}

// The mouse button or the fingers that are down: one moves the drawing, two also zoom it.
const fingers = new Map<number, Point>();

function middleOf(points: Point[]) {
  const [a, b = a] = points;
  if (!a || !b) return { x: 0, y: 0, apart: 0 };
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, apart: Math.hypot(a.x - b.x, a.y - b.y) };
}

function onPointerDown(event: PointerEvent) {
  if (event.button !== 0 || fingers.size === 2) return;
  stage.value?.setPointerCapture(event.pointerId);
  fingers.set(event.pointerId, pointOf(event));
}

function onPointerMove(event: PointerEvent) {
  if (!fingers.has(event.pointerId)) return;
  const before = middleOf([...fingers.values()]);
  fingers.set(event.pointerId, pointOf(event));
  const after = middleOf([...fingers.values()]);
  move({ x: after.x - before.x, y: after.y - before.y });
  if (before.apart > 0 && after.apart > 0) zoom({ factor: after.apart / before.apart, at: after });
}

function onPointerEnd(event: PointerEvent) {
  fingers.delete(event.pointerId);
}

const KEYS: Record<string, () => void> = {
  "+": () => zoom({ factor: STEP }),
  "=": () => zoom({ factor: STEP }),
  "-": () => zoom({ factor: 1 / STEP }),
  "0": fit,
  "ArrowLeft": () => move({ x: ARROW_PX, y: 0 }),
  "ArrowRight": () => move({ x: -ARROW_PX, y: 0 }),
  "ArrowUp": () => move({ x: 0, y: ARROW_PX }),
  "ArrowDown": () => move({ x: 0, y: -ARROW_PX }),
};

function onKeydown(event: KeyboardEvent) {
  // Ctrl and + is the browser's own zoom.
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  const act = KEYS[event.key];
  if (!act) return;
  event.preventDefault();
  act();
}

/** The keys work at once: the drawing takes the focus, not the first button. */
function onOpenAutoFocus(event: Event) {
  event.preventDefault();
  stage.value?.focus({ preventScroll: true });
}
</script>

<template>
  <UModal
    v-model:open="open"
    title="Diagram"
    :content="{ onOpenAutoFocus }"
    :close="{ size: 'xs' }"
    :ui="{ header: 'min-h-11 items-center px-4 py-1.5 sm:px-4', close: 'static', title: 'text-sm max-sm:sr-only', content: 'h-4/5 max-w-5xl motion-reduce:animate-none!', body: 'min-h-0 overflow-hidden p-0 sm:p-0' }"
  >
    <template #actions>
      <div class="ms-auto flex items-center gap-1 max-sm:ms-0 max-sm:me-auto">
        <UButton
          color="neutral"
          variant="ghost"
          size="xs"
          icon="i-lucide-zoom-out"
          aria-label="Zoom out"
          data-testid="diagram-zoom-out"
          @click="zoom({ factor: 1 / STEP })"
        />
        <span
          class="w-10 text-center text-xs tabular-nums text-muted"
          data-testid="diagram-percent"
        >{{ percent }}</span>
        <UButton
          color="neutral"
          variant="ghost"
          size="xs"
          icon="i-lucide-zoom-in"
          aria-label="Zoom in"
          data-testid="diagram-zoom-in"
          @click="zoom({ factor: STEP })"
        />
        <UButton
          color="neutral"
          variant="ghost"
          size="xs"
          icon="i-lucide-maximize"
          label="Fit"
          data-testid="diagram-fit"
          @click="fit"
        />
      </div>
    </template>
    <template #body>
      <div
        ref="stage"
        class="relative size-full cursor-grab touch-none overflow-hidden select-none active:cursor-grabbing"
        role="img"
        tabindex="0"
        :aria-label="`Diagram: ${source}`"
        data-testid="mermaid-full"
        @wheel.prevent="onWheel"
        @dblclick="zoom({ factor: 2, at: pointOf($event) })"
        @pointerdown="onPointerDown"
        @pointermove="onPointerMove"
        @pointerup="onPointerEnd"
        @pointercancel="onPointerEnd"
        @keydown="onKeydown"
      >
        <div
          :ref="putCopy"
          class="absolute left-0 top-0 origin-top-left"
          :class="view ? '' : 'invisible'"
          :style="view ? { transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` } : undefined"
        />
      </div>
    </template>
  </UModal>
</template>
