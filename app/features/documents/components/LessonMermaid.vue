<script setup lang="ts">
import DiagramViewer from "./DiagramViewer.vue";
import { AUTHOR_VIEW } from "~/features/documents/utils/embeds";
import { loadMermaid } from "~/features/documents/utils/load-mermaid";

// A `mermaid` code block, drawn in the browser only (decision 0046). The server and the first paint show the diagram
// text; after mounting, Mermaid is loaded (a dynamic import, so no other page pays for it) in strict mode, which
// sanitizes its own SVG and turns off click handlers and HTML labels. The text is only ever put in as text.
// Screen readers get the diagram's text as its label (an SVG of boxes and arrows reads as nothing useful).
// A diagram that can't be drawn stays as text; only the author's preview says so (a learner can't fix it).

const props = defineProps<{
  source: string;
  /** A click, or the Open button, shows the drawing in a big dialog (the lesson page; the editor leaves it off). */
  zoomable?: boolean;
}>();

/** Mermaid's dark theme has two texts under 4.5:1: the labels on arrows and relations, and a sequence diagram's note. */
const DARK_CONTRAST = { edgeLabelBackground: "#505050", noteTextColor: "#cccccc" };

/** What the box shows before the first drawing. Not the live prop: Vue would write each new text over the drawing. */
const firstText = props.source;
const authorView = inject(AUTHOR_VIEW, false);
const target = useTemplateRef<HTMLElement>("target");
const stage = useTemplateRef<HTMLElement>("stage");
const failed = ref(false);
/** Drawn once (or failed). The author's text stands right above the drawing, so until then a plain box holds its place. */
const settled = ref(false);
const zoomOpen = ref(false);
const colorMode = useColorMode();

/**
 * Draws out of sight and swaps the finished drawing in. What is on the page (the text at first, then the last drawing)
 * stays until then, so a new theme or an edit never shrinks the box and moves the text around it.
 */
async function drawNow() {
  const element = target.value;
  if (!element || !stage.value) return;
  const drawing = document.createElement("pre");
  drawing.textContent = props.source;
  stage.value.replaceChildren(drawing);
  try {
    const mermaid = await loadMermaid();
    const dark = colorMode.value === "dark";
    mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: dark ? "dark" : "default", themeVariables: dark ? DARK_CONTRAST : {} });
    await mermaid.run({ nodes: [drawing], suppressErrors: false });
    element.replaceChildren(...drawing.childNodes);
    failed.value = false;
  } catch {
    element.textContent = props.source;
    failed.value = true;
  } finally {
    stage.value?.replaceChildren();
    settled.value = true;
  }
}

// One draw at a time, and only the newest: while the author types, a draw that would start after a newer request is
// skipped, so an older diagram never lands on top of a newer one.
let latest = 0;
let queue: Promise<void> = Promise.resolve();

function draw() {
  const run = ++latest;
  queue = queue.then(() => (run === latest ? drawNow() : undefined));
  return queue;
}

const canOpen = computed(() => props.zoomable && settled.value && !failed.value);

function currentDrawing() {
  return target.value?.querySelector("svg");
}

/** A click on the drawing opens it; the end of a drag that selected some of its text doesn't. */
function onDrawingClick() {
  if (canOpen.value && getSelection()?.isCollapsed !== false) zoomOpen.value = true;
}

onMounted(draw);
watch([() => props.source, () => colorMode.value], draw);
</script>

<template>
  <figure
    class="relative my-5"
    data-testid="mermaid"
  >
    <!-- There from the start, so the button doesn't move the text when it appears. -->
    <div
      v-if="zoomable"
      class="flex min-h-9 items-center justify-between gap-2 border border-b-0 border-default bg-default ps-4 pe-2"
    >
      <p
        class="text-xs text-muted"
        aria-hidden="true"
      >
        Diagram
      </p>
      <UButton
        v-if="canOpen"
        color="neutral"
        variant="ghost"
        size="xs"
        icon="i-lucide-maximize"
        label="Open"
        aria-label="Open the diagram"
        aria-haspopup="dialog"
        data-testid="mermaid-zoom"
        @click="zoomOpen = true"
      />
    </div>
    <!-- Hidden from screen readers and not a button: the Open button does the same for the keyboard. -->
    <pre
      ref="target"
      class="overflow-x-auto border border-default p-4 text-sm"
      :class="[
        authorView && !settled ? 'h-60 animate-pulse overflow-y-hidden bg-elevated text-transparent motion-reduce:animate-none' : 'bg-default',
        canOpen ? 'cursor-zoom-in' : '',
      ]"
      aria-hidden="true"
      @click="onDrawingClick"
    >{{ firstText }}</pre>
    <!-- Where the next drawing is made: laid out at full width, which Mermaid measures, but unseen and with no height. -->
    <div
      ref="stage"
      class="invisible absolute inset-x-0 top-0 h-0 overflow-hidden text-sm"
      aria-hidden="true"
    />
    <figcaption
      class="sr-only"
      data-testid="mermaid-label"
    >
      Diagram: {{ source }}
    </figcaption>
    <DiagramViewer
      v-if="canOpen"
      v-model:open="zoomOpen"
      :source="source"
      :drawing="currentDrawing"
    />
    <p
      v-if="failed && authorView"
      class="mt-1 text-xs text-error"
      data-testid="mermaid-failed"
    >
      This diagram could not be drawn. Check its text.
    </p>
  </figure>
</template>
