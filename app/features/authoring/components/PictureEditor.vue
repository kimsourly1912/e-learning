<script setup lang="ts">
import type { Cropper, CropperImage, CropperSelection } from "cropperjs";
import { refDebounced, useMediaQuery } from "@vueuse/core";
import {
  MAX_ZOOM,
  centredPlace,
  cropRect,
  fitWithin,
  frameBounds,
  frameIn,
  freeCropRect,
  freeLimits,
  heldResize,
  holdPlace,
  matrixFromPlace,
  moveFrame,
  pictureRect,
  placeFromMatrix,
  reframeFree,
  reframePlace,
  shapeFrame,
  stepResize,
  turnedSize,
  wholePlace,
  zoomOf,
  zoomPlace,
} from "~/features/authoring/utils/crop";
import type { Handle, Place, Rect, Size } from "~/features/authoring/utils/crop";
import { drawTurned, redrawImage } from "~/features/authoring/utils/shrink-image";

// The picture editor. With a `ratio` (a cover) the frame has that shape and stays still, with the picture moving, zooming
// and turning behind it (arrows move, the slider zooms). Without one (a lesson picture) the frame starts around the whole
// picture and is moved and resized inside it, by its handles or the keys. Cropper.js only draws and reports drags, the
// wheel and pinches: every limit is our own arithmetic (utils/crop.ts) and the file is drawn from the full picture
// (utils/shrink-image.ts). This is the one file that knows Cropper. It is loaded when the dialog opens, and its own
// `keyboard` stays off: that one listens on the whole page, and its Delete key removes the frame.

const props = defineProps<{
  open: boolean;
  file: File | null;
  /** The frame's shape, width / height. Without it the author chooses the frame. */
  ratio?: number;
  /** The largest the finished picture may be. */
  maxWidth: number;
  maxHeight: number;
  maxBytes: number;
  /** A first try that loses nothing, for a PNG or WebP (`redrawImage`). */
  exact?: { maxWidth: number; maxHeight: number; maxBytes: number };
  saveLabel: string;
  /** Say when the result is narrow enough to look blurry. */
  warnBlurry?: boolean;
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

/** The free frame's handles: inside it one that moves it, on its edges and corners those that resize it. */
const HANDLES = "<cropper-handle action=\"move\" plain></cropper-handle>"
  + ["n", "e", "s", "w", "ne", "nw", "se", "sw"]
    .map((side) => `<cropper-handle action="${side}-resize" theme-color="var(--ui-secondary)"></cropper-handle>`)
    .join("");
/** The shapes a free frame can be given. */
const SHAPES = [
  { label: "Free", value: undefined },
  { label: "16:9", value: 16 / 9 },
  { label: "4:3", value: 4 / 3 },
  { label: "1:1", value: 1 },
];

function template() {
  return "<cropper-canvas class=\"h-full w-full\" aria-hidden=\"true\">"
    // `initial-fit` empty: Cropper centres the picture when it loads but never sizes it. Its own handler can run after
    // ours, and would undo the size we gave.
    + "<cropper-image translatable scalable initial-fit=\"\"></cropper-image>"
    + "<cropper-shade theme-color=\"color-mix(in oklab, var(--ui-bg) 70%, transparent)\"></cropper-shade>"
    + "<cropper-handle action=\"move\" plain></cropper-handle>"
    + `<cropper-selection outlined theme-color="var(--ui-secondary)"${props.ratio ? "" : " movable resizable precise"}>`
    + "<cropper-grid bordered covered theme-color=\"var(--ui-border-accented)\"></cropper-grid>"
    + (props.ratio ? "" : HANDLES)
    + "</cropper-selection>"
    + "</cropper-canvas>";
}

const phone = useMediaQuery("(max-width: 639px)");
const area = useTemplateRef<HTMLDivElement>("area");

const ready = ref(false);
/** The browser could decode the picture. Until then nothing is sent, not even as it is. */
const readable = ref(false);
const busy = ref<"save" | "asIs" | null>(null);
const failure = ref<string | null>(null);
const zoom = ref(1);
/** The shape the free frame keeps; undefined is any. */
const shape = ref<number | undefined>();
const result = ref<(Size & { upTo: boolean }) | null>(null);
const sizeText = computed(() => (result.value ? `Result: ${result.value.upTo ? "up to " : ""}${result.value.width} × ${result.value.height} pixels` : ""));
const blurry = computed(() => !!props.warnBlurry && !!result.value && result.value.width < SHARP_WIDTH);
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
let box: Size = { width: 0, height: 0 };
/** The free frame's drag that is on, with the frame as it began. */
let drag: { handle: Handle | "move"; start: Rect } | null = null;
/** We are setting the selection ourselves: its change event is not a drag. */
let setting = false;
/** Takes the free frame's listeners off again. */
let unlisten: (() => void) | null = null;

function unmountPicture() {
  image?.removeEventListener("transform", onTransform);
  unlisten?.();
  unlisten = null;
  drag = null;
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
  shape.value = undefined;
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
    cropper = new Cropper(drawPreview(source), { container: area.value, template: template() });
    image = cropper.getCropperImage();
    selection = cropper.getCropperSelection();
    await image?.$ready();
    if (current !== session || !image || !selection) return;
    if (props.ratio) {
      // The still frame and its lines only show; drags go to the handle under them.
      selection.style.pointerEvents = "none";
      frame = measureFrame();
      place = centredPlace({ frame, size: preview });
      showFrame();
      apply(place);
    } else {
      startWhole();
      listen({ frameElement: selection, canvas: cropper.getCropperCanvas() });
    }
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

function listen(options: { frameElement: CropperSelection; canvas: HTMLElement | null }) {
  const { frameElement, canvas } = options;
  frameElement.addEventListener("change", onSelection);
  canvas?.addEventListener("actionstart", onDragStart);
  unlisten = () => {
    frameElement.removeEventListener("change", onSelection);
    canvas?.removeEventListener("actionstart", onDragStart);
  };
}

function measureBox() {
  return { width: area.value?.clientWidth ?? 0, height: area.value?.clientHeight ?? 0 };
}

function measureFrame() {
  return frameIn({ box: measureBox(), ratio: props.ratio!, margin: MARGIN });
}

function showFrame() {
  setting = true;
  selection?.$change(frame.x, frame.y, frame.width, frame.height);
  setting = false;
}

/** The whole picture in the box, with the frame around it, or the largest one of the chosen shape. */
function startWhole() {
  box = measureBox();
  place = wholePlace({ box, margin: MARGIN, size: preview });
  frame = shape.value ? shapeFrame({ bounds: pictureRect({ place, size: preview }), ratio: shape.value }) : pictureRect({ place, size: preview });
  showFrame();
  apply(place);
}

function bounds() {
  return frameBounds({ box, margin: MARGIN, size: preview, place });
}

function limits() {
  return props.ratio ? undefined : freeLimits({ box, margin: MARGIN, size: preview, frame });
}

/** The box changed size (the window, a turned phone): the frame moves, and shows the same part of the picture. */
function refit() {
  if (!image || !selection || !area.value?.clientWidth) return;
  if (!props.ratio) {
    const next = measureBox();
    if (next.width === box.width && next.height === box.height) return;
    const moved = reframeFree({ place, frame, size: preview, zoom: zoom.value, box: next, margin: MARGIN });
    box = next;
    frame = moved.frame;
    drag = null;
    showFrame();
    apply(moved.place);
    return;
  }
  const next = measureFrame();
  if (next.width === frame.width && next.height === frame.height && next.x === frame.x && next.y === frame.y) return;
  const moved = reframePlace({ place, from: frame, to: next });
  frame = next;
  showFrame();
  apply(holdPlace({ next: moved, previous: moved, frame, size: preview }));
}

/** Zoom and the result's size, from where the picture and the frame are now. */
function report() {
  zoom.value = zoomOf({ place, frame, size: preview, limits: limits() });
  if (!bitmap) return;
  const options = { picture: bitmap, turns, preview, place, frame };
  const size = props.ratio ? cropRect(options) : freeCropRect(options);
  const usual = fitWithin({ size, maxWidth: props.maxWidth, maxHeight: props.maxHeight });
  // A screenshot that stays exact and small is kept larger: known only once it is made.
  const exact = props.exact && props.file?.type !== "image/jpeg" ? fitWithin({ size, ...props.exact }) : usual;
  result.value = exact.width > usual.width ? { ...exact, upTo: true } : { ...usual, upTo: false };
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
  const held = holdPlace({ next, previous: placeFromMatrix({ matrix: oldMatrix, size: preview }), frame, size: preview, limits: limits() });
  const off = Math.abs(held.left - next.left) + Math.abs(held.top - next.top) + Math.abs(held.scale - next.scale);
  if (off > 1e-6) {
    event.preventDefault();
    apply(held);
    return;
  }
  place = next;
  report();
}

function onDragStart(event: Event) {
  const { action, relatedEvent } = (event as CustomEvent<{ action: string; relatedEvent: Event }>).detail;
  const pressed = relatedEvent.target;
  drag = null;
  if (action.endsWith("-resize")) drag = { handle: action.slice(0, -"-resize".length) as Handle, start: frame };
  // "move" inside the frame moves the frame; outside it, it moves the picture.
  else if (action === "move" && pressed instanceof Node && selection?.contains(pressed)) drag = { handle: "move", start: frame };
}

/** The free frame was dragged: stopped at the picture and the box, and never too small. */
function onSelection(event: Event) {
  if (setting) return;
  const proposed = (event as CustomEvent<Rect>).detail;
  event.preventDefault();
  if (!drag) return;
  frame = drag.handle === "move"
    ? moveFrame({ frame, dx: proposed.x - frame.x, dy: proposed.y - frame.y, bounds: bounds() })
    : heldResize({ start: drag.start, proposed, handle: drag.handle, bounds: bounds(), ratio: shape.value });
  showFrame();
  report();
}

function setShape(ratio: number | undefined) {
  shape.value = ratio;
  if (!ratio || !ready.value) return;
  frame = shapeFrame({ bounds: bounds(), ratio });
  showFrame();
  report();
}

function setZoom(value: number | number[] | undefined) {
  if (!ready.value || typeof value !== "number") return;
  apply(zoomPlace({ place, zoom: value, frame, size: preview, limits: limits() }));
}

function onKey(event: KeyboardEvent) {
  const step = props.ratio && event.shiftKey ? BIG_STEP : STEP;
  const moves: Record<string, [number, number]> = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
  const move = moves[event.key];
  if (!move || !ready.value || event.altKey || event.ctrlKey || event.metaKey) return;
  event.preventDefault();
  const [dx, dy] = move;
  if (props.ratio) {
    const next = { left: place.left + dx, top: place.top + dy, scale: place.scale };
    apply(holdPlace({ next, previous: place, frame, size: preview }));
    return;
  }
  const options = { frame, dx, dy, bounds: bounds() };
  frame = event.shiftKey ? stepResize({ ...options, ratio: shape.value }) : moveFrame(options);
  showFrame();
  report();
}

/** The preview is drawn again, turned, and starts centred. */
async function redraw(quarterTurns: number) {
  turns = quarterTurns % 4;
  unmountPicture();
  await mountPicture();
}

async function reset() {
  shape.value = undefined;
  if (turns !== 0) return redraw(0);
  if (props.ratio) apply(centredPlace({ frame, size: preview }));
  else startWhole();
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
  const { file, ratio, maxWidth, maxHeight, maxBytes, exact } = props;
  const source = bitmap;
  if (!file || !source || !ready.value) return;
  const options = { picture: source, turns, preview, place, frame };
  const rect = ratio ? cropRect(options) : freeCropRect(options);
  return finish({
    kind: "save",
    make: () => redrawImage({ file, bitmap: source, turns, rect, maxWidth, maxHeight, maxBytes, exact }),
    problem: "This picture couldn't be saved. Try again, or choose another one.",
  });
}

/** The whole picture, uncropped, but drawn again like a crop: the picked file itself is never sent. */
function useAsItIs() {
  const { file, maxWidth, maxHeight, maxBytes, exact } = props;
  if (!file) return;
  return finish({ kind: "asIs", make: () => redrawImage({ file, maxWidth, maxHeight, maxBytes, exact }), problem: UNREADABLE });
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
            <template v-if="props.ratio">
              Drag to move, or use the arrow keys (with Shift to move further).
            </template>
            <template v-else>
              Drag the frame or its handles, or drag outside it to move the picture. Arrow keys move the frame; Shift with an arrow resizes it.
            </template>
            Zoom with the slider, the wheel or two fingers. A moving picture becomes a still one.
          </p>
        </div>
        <div class="space-y-4">
          <div
            v-if="!props.ratio"
            class="space-y-2"
            role="group"
            aria-labelledby="picture-editor-shape"
          >
            <p
              id="picture-editor-shape"
              class="text-2xs font-medium uppercase tracking-label text-muted"
            >
              Shape
            </p>
            <div class="flex flex-wrap gap-2">
              <UButton
                v-for="option in SHAPES"
                :key="option.label"
                size="sm"
                color="neutral"
                :variant="shape === option.value ? 'solid' : 'outline'"
                :label="option.label"
                :aria-pressed="shape === option.value"
                :disabled="!ready || busy !== null"
                data-testid="picture-shape"
                @click="setShape(option.value)"
              />
            </div>
          </div>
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
