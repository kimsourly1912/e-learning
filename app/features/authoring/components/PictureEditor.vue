<script setup lang="ts">
import type { Cropper, CropperImage, CropperSelection } from "cropperjs";
import { refDebounced, useMediaQuery } from "@vueuse/core";
import {
  MAX_ZOOM,
  centredPlace,
  cropRect,
  fitWithin,
  frameIn,
  holdPlace,
  matrixFromPlace,
  placeFromMatrix,
  reframePlace,
  turnedSize,
  zoomOf,
  zoomPlace,
} from "~/features/authoring/utils/crop";
import type { Place, Rect, Size } from "~/features/authoring/utils/crop";
import { drawTurned, redrawImage } from "~/features/authoring/utils/shrink-image";

// The picture editor: a frame of a fixed shape that stays still, with the picture moving, zooming and turning behind it
// (arrows move, the slider zooms). Cropper.js only draws the picture and reports drags, the wheel and pinches: the crop
// is our own arithmetic (utils/crop.ts) and the file is drawn from the full picture (utils/shrink-image.ts). This is the
// one file that knows Cropper. It is loaded when the dialog opens, and its own `keyboard` stays off: that one listens on
// the whole page, and its Delete key removes the frame.

const props = defineProps<{
  open: boolean;
  file: File | null;
  /** The frame's shape, width / height. */
  ratio: number;
  /** The largest the finished picture may be. */
  maxWidth: number;
  maxHeight: number;
  maxBytes: number;
  saveLabel: string;
}>();
const emit = defineEmits<{
  done: [file: File];
  cancel: [];
  /** The dialog has finished closing: the place to give the focus back. */
  closed: [];
}>();

/** The preview's longest side: enough for the screen, and small enough for a data: address. */
const PREVIEW_SIDE = 1600;
/** Screen pixels between the frame and the edge of the box, so the picture outside the frame shows. */
const MARGIN = 16;
const STEP = 10;
const BIG_STEP = 50;
const SHARP_WIDTH = 800;
const UNREADABLE = "This picture can't be opened. It may be damaged: choose another one.";

const TEMPLATE = "<cropper-canvas class=\"h-full w-full\" aria-hidden=\"true\">"
  + "<cropper-image translatable scalable></cropper-image>"
  + "<cropper-shade theme-color=\"color-mix(in oklab, var(--ui-bg) 70%, transparent)\"></cropper-shade>"
  + "<cropper-handle action=\"move\" plain></cropper-handle>"
  + "<cropper-selection outlined theme-color=\"var(--ui-secondary)\">"
  + "<cropper-grid bordered covered theme-color=\"var(--ui-border-accented)\"></cropper-grid>"
  + "</cropper-selection>"
  + "</cropper-canvas>";

const phone = useMediaQuery("(max-width: 639px)");
const area = useTemplateRef<HTMLDivElement>("area");

const ready = ref(false);
/** The browser could decode the picture. Until then nothing is sent, not even as it is. */
const readable = ref(false);
const busy = ref<"save" | "asIs" | null>(null);
const failure = ref<string | null>(null);
const zoom = ref(1);
const result = ref<Size | null>(null);
const sizeText = computed(() => (result.value ? `Result: ${result.value.width} × ${result.value.height} pixels` : ""));
const blurry = computed(() => !!result.value && result.value.width < SHARP_WIDTH);
/** Read out after a change settles, not on every pixel of a drag. */
const spoken = refDebounced(computed(() => (blurry.value ? `${sizeText.value}. It may look blurry.` : sizeText.value)), 600);

// What the screen doesn't read, so not reactive. `session` changes on every open and close: work from before is dropped.
let session = 0;
let shown = false;
let mounting = false;
let bitmap: ImageBitmap | null = null;
let turns = 0;
let cropper: Cropper | null = null;
let image: CropperImage | null = null;
let selection: CropperSelection | null = null;
let preview: Size = { width: 1, height: 1 };
let frame: Rect = { x: 0, y: 0, width: 1, height: 1 };
let place: Place = { left: 0, top: 0, scale: 1 };
let observer: ResizeObserver | null = null;

function unmountPicture() {
  image?.removeEventListener("transform", onTransform);
  cropper?.destroy();
  cropper = null;
  image = null;
  selection = null;
  ready.value = false;
}

function release() {
  session += 1;
  mounting = false;
  observer?.disconnect();
  observer = null;
  unmountPicture();
  bitmap?.close();
  bitmap = null;
  readable.value = false;
}

async function start() {
  release();
  const current = session;
  turns = 0;
  zoom.value = 1;
  result.value = null;
  busy.value = null;
  failure.value = null;
  if (!props.file) return;
  try {
    const opened = await createImageBitmap(props.file);
    if (current !== session) return opened.close();
    bitmap = opened;
    readable.value = true;
  } catch {
    if (current === session) failure.value = UNREADABLE;
    return;
  }
  await mountPicture();
}

/** The dialog is on screen at its real size, so Cropper can measure its box. */
async function onShown() {
  shown = true;
  await mountPicture();
}

function onHidden() {
  if (props.open) return;
  shown = false;
  release();
  emit("closed");
}

/** A turned, smaller copy of the picture, as a data: address (the page's CSP allows no blob: pictures). */
function drawPreview(source: ImageBitmap) {
  const full = turnedSize({ size: source, turns });
  preview = fitWithin({ size: full, maxWidth: PREVIEW_SIDE, maxHeight: PREVIEW_SIDE });
  const canvas = document.createElement("canvas");
  canvas.width = preview.width;
  canvas.height = preview.height;
  const context = canvas.getContext("2d");
  context?.scale(preview.width / full.width, preview.height / full.height);
  if (context) drawTurned({ context, bitmap: source, turns });
  const picture = document.createElement("img");
  picture.alt = "";
  picture.src = canvas.toDataURL(props.file?.type === "image/jpeg" ? "image/jpeg" : "image/png");
  return picture;
}

async function mountPicture() {
  if (!shown || !bitmap || !area.value || cropper || mounting) return;
  const current = session;
  const source = bitmap;
  mounting = true;
  try {
    const { Cropper } = await import("cropperjs");
    if (current !== session || !area.value) return;
    cropper = new Cropper(drawPreview(source), { container: area.value, template: TEMPLATE });
    image = cropper.getCropperImage();
    selection = cropper.getCropperSelection();
    await image?.$ready();
    if (current !== session || !image || !selection) return;
    // The frame and its lines only show; drags go to the handle under them.
    selection.style.pointerEvents = "none";
    frame = measureFrame();
    place = centredPlace({ frame, size: preview });
    selection.$change(frame.x, frame.y, frame.width, frame.height);
    apply(place);
    image.addEventListener("transform", onTransform);
    observer ??= new ResizeObserver(refit);
    observer.observe(area.value);
    ready.value = true;
  } catch {
    if (current !== session) return;
    unmountPicture();
    failure.value = "The editor couldn't be loaded. Check your connection and try again, or use the picture as it is.";
  } finally {
    if (current === session) mounting = false;
  }
}

function measureFrame() {
  const box = { width: area.value?.clientWidth ?? 0, height: area.value?.clientHeight ?? 0 };
  return frameIn({ box, ratio: props.ratio, margin: MARGIN });
}

/** The box changed size (the window, a turned phone): the frame moves, and shows the same part of the picture. */
function refit() {
  if (!image || !selection || !area.value?.clientWidth) return;
  const next = measureFrame();
  if (next.width === frame.width && next.height === frame.height && next.x === frame.x && next.y === frame.y) return;
  const moved = reframePlace({ place, from: frame, to: next });
  frame = next;
  selection.$change(frame.x, frame.y, frame.width, frame.height);
  apply(holdPlace({ next: moved, previous: moved, frame, size: preview }));
}

/** Zoom and the result's size, from where the picture is now. */
function report() {
  zoom.value = zoomOf({ place, frame, size: preview });
  if (!bitmap) return;
  const size = cropRect({ picture: bitmap, turns, preview, place, frame });
  result.value = fitWithin({ size, maxWidth: props.maxWidth, maxHeight: props.maxHeight });
}

function apply(next: Place) {
  place = next;
  image?.$setTransform(...matrixFromPlace({ place: next, size: preview }));
  report();
}

/** A drag, the wheel or a pinch: stopped at the frame's edges and the zoom limits. */
function onTransform(event: Event) {
  const { matrix, oldMatrix } = (event as CustomEvent<{ matrix: number[]; oldMatrix: number[] }>).detail;
  const next = placeFromMatrix({ matrix, size: preview });
  const held = holdPlace({ next, previous: placeFromMatrix({ matrix: oldMatrix, size: preview }), frame, size: preview });
  const off = Math.abs(held.left - next.left) + Math.abs(held.top - next.top) + Math.abs(held.scale - next.scale);
  if (off > 1e-6) {
    event.preventDefault();
    apply(held);
    return;
  }
  place = next;
  report();
}

function setZoom(value: number | number[] | undefined) {
  if (!ready.value || typeof value !== "number") return;
  apply(zoomPlace({ place, zoom: value, frame, size: preview }));
}

function onKey(event: KeyboardEvent) {
  const step = event.shiftKey ? BIG_STEP : STEP;
  const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
  const move = moves[event.key];
  if (!move || !ready.value || event.altKey || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  const next = { left: place.left + move[0], top: place.top + move[1], scale: place.scale };
  apply(holdPlace({ next, previous: place, frame, size: preview }));
}

/** The preview is drawn again, turned, and starts centred. */
async function redraw(quarterTurns: number) {
  turns = quarterTurns % 4;
  unmountPicture();
  await mountPicture();
}

async function reset() {
  if (turns !== 0) return redraw(0);
  apply(centredPlace({ frame, size: preview }));
}

async function finish(options: { kind: "save" | "asIs"; make: () => Promise<File | null>; problem: string }) {
  const { kind, make, problem } = options;
  if (busy.value) return;
  const current = session;
  busy.value = kind;
  failure.value = null;
  const made = await make();
  // `session` changes only once the dialog has finished closing: a cancel counts at once.
  if (current !== session || !props.open) return;
  busy.value = null;
  if (made) emit("done", made);
  else failure.value = problem;
}

function save() {
  const { file, maxWidth, maxHeight, maxBytes } = props;
  const source = bitmap;
  if (!file || !source || !ready.value) return;
  const rect = cropRect({ picture: source, turns, preview, place, frame });
  return finish({
    kind: "save",
    make: () => redrawImage({ file, bitmap: source, turns, rect, maxWidth, maxHeight, maxBytes }),
    problem: "This picture couldn't be saved. Try again, or choose another one.",
  });
}

/** The whole picture, uncropped, but drawn again like a crop: the picked file itself is never sent. */
function useAsItIs() {
  const { file, maxWidth, maxHeight, maxBytes } = props;
  if (!file) return;
  return finish({ kind: "asIs", make: () => redrawImage({ file, maxWidth, maxHeight, maxBytes }), problem: UNREADABLE });
}

watch(() => props.open, (open) => {
  if (open) void start();
}, { immediate: true });
onBeforeUnmount(release);
</script>

<template>
  <UModal
    :open="props.open"
    title="Edit picture"
    description="Choose the part of the picture to show."
    :fullscreen="phone"
    :ui="{
      content: phone ? 'motion-reduce:animate-none' : 'max-w-3xl motion-reduce:animate-none',
      overlay: 'motion-reduce:animate-none',
    }"
    @update:open="(open: boolean) => !open && emit('cancel')"
    @after:enter="onShown"
    @after:leave="onHidden"
  >
    <template #body>
      <div
        class="grid gap-4 sm:grid-cols-[minmax(0,1fr)_14rem]"
        data-testid="picture-editor"
      >
        <div class="min-w-0 space-y-2">
          <div
            ref="area"
            role="application"
            tabindex="0"
            aria-label="Picture to crop"
            aria-describedby="picture-editor-hint"
            class="h-72 w-full overflow-hidden border border-default bg-elevated outline-primary/25 focus-visible:outline-3 focus-visible:outline-offset-2 sm:h-96"
            data-testid="picture-area"
            @keydown="onKey"
          />
          <p
            id="picture-editor-hint"
            class="text-xs text-muted"
          >
            Drag to move, or use the arrow keys (with Shift to move further). Zoom with the slider, the wheel or two fingers. A moving picture becomes a still one.
          </p>
        </div>
        <div class="space-y-4">
          <div class="space-y-2">
            <p class="text-2xs font-medium uppercase tracking-label text-muted">
              Zoom
            </p>
            <USlider
              :model-value="zoom"
              :min="1"
              :max="MAX_ZOOM"
              :step="0.01"
              :disabled="!ready"
              color="neutral"
              aria-label="Zoom"
              :aria-valuetext="`${Math.round(zoom * 100)}%`"
              @update:model-value="setZoom"
            />
          </div>
          <div class="flex flex-wrap gap-2">
            <UButton
              size="sm"
              color="neutral"
              variant="outline"
              icon="i-lucide-rotate-cw"
              label="Rotate 90°"
              :disabled="!ready || busy !== null"
              data-testid="picture-rotate"
              @click="redraw(turns + 1)"
            />
            <UButton
              size="sm"
              color="neutral"
              variant="outline"
              label="Reset"
              :disabled="!ready || busy !== null"
              data-testid="picture-reset"
              @click="reset"
            />
          </div>
          <div class="space-y-1 text-xs tabular-nums">
            <p
              class="text-muted"
              data-testid="picture-size"
            >
              {{ sizeText }}
            </p>
            <p
              v-if="blurry"
              class="text-warning"
              data-testid="picture-blurry"
            >
              Under {{ SHARP_WIDTH }} pixels wide: it may look blurry.
            </p>
          </div>
          <p
            class="sr-only"
            role="status"
          >
            {{ spoken }}
          </p>
          <UAlert
            v-if="failure"
            color="error"
            variant="subtle"
            :description="failure"
            data-testid="picture-failure"
          />
        </div>
      </div>
    </template>
    <template #footer>
      <div class="flex w-full flex-wrap items-center justify-between gap-2">
        <UButton
          size="sm"
          color="neutral"
          variant="ghost"
          label="Cancel"
          data-testid="picture-cancel"
          @click="emit('cancel')"
        />
        <div class="flex gap-2">
          <UButton
            size="sm"
            color="neutral"
            variant="outline"
            label="Use as it is"
            :loading="busy === 'asIs'"
            :disabled="!readable || busy !== null"
            data-testid="picture-as-is"
            @click="useAsItIs"
          />
          <UButton
            size="sm"
            :label="props.saveLabel"
            :loading="busy === 'save'"
            :disabled="!ready || busy !== null"
            data-testid="picture-save"
            @click="save"
          />
        </div>
      </div>
    </template>
  </UModal>
</template>
