<script setup lang="ts">
import { AUTHOR_VIEW } from "./embeds";

// A `mermaid` code block, drawn in the browser only (decision 0046). The server and the first paint show the diagram
// text; after mounting, Mermaid is loaded (a dynamic import, so no other page pays for it) in strict mode, which
// sanitizes its own SVG and turns off click handlers and HTML labels. The text is only ever put in as text.
// Screen readers get the diagram's text as its label (an SVG of boxes and arrows reads as nothing useful).
// A diagram that can't be drawn stays as text; only the author's preview says so (a learner can't fix it).

const props = defineProps<{ source: string }>();

/** What the box shows before the first drawing. Not the live prop: Vue would write each new text over the drawing. */
const firstText = props.source;
const authorView = inject(AUTHOR_VIEW, false);
const target = useTemplateRef<HTMLElement>("target");
const stage = useTemplateRef<HTMLElement>("stage");
const failed = ref(false);
/** Drawn once (or failed). The author's text stands right above the drawing, so until then a plain box holds its place. */
const settled = ref(false);
const colorMode = useColorMode();

/**
 * Loads Mermaid. `import.meta.client` is false when the server bundle is built, so the bundler drops the import and
 * Mermaid (about 1 MB of diagram code) never reaches the Worker.
 * d3-transition adds `.transition()` to d3's selections, which Mermaid calls when the pointer leaves a box. Mermaid gets
 * it only through `d3`, which is marked free of side effects, so the bundler drops it unless it is imported here.
 */
async function loadMermaid() {
  if (!import.meta.client) throw new Error("Mermaid runs in the browser only");
  const [{ default: mermaid }] = await Promise.all([import("mermaid"), import("d3-transition")]);
  return mermaid;
}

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
    mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: colorMode.value === "dark" ? "dark" : "default" });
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

onMounted(draw);
watch([() => props.source, () => colorMode.value], draw);
</script>

<template>
  <figure
    class="relative my-5"
    data-testid="mermaid"
  >
    <pre
      ref="target"
      class="overflow-x-auto border border-default p-4 text-sm"
      :class="authorView && !settled ? 'h-60 animate-pulse overflow-y-hidden bg-elevated text-transparent motion-reduce:animate-none' : 'bg-default'"
      aria-hidden="true"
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
    <p
      v-if="failed && authorView"
      class="mt-1 text-xs text-error"
      data-testid="mermaid-failed"
    >
      This diagram could not be drawn. Check its text.
    </p>
  </figure>
</template>
