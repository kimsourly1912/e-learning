<script setup lang="ts">
import { AUTHOR_VIEW } from "./embeds";

// A `mermaid` code block, drawn in the browser only (decision 0046). The server and the first paint show the diagram
// text; after mounting, Mermaid is loaded (a dynamic import, so no other page pays for it) in strict mode, which
// sanitizes its own SVG and turns off click handlers and HTML labels. The text is only ever put in as text.
// Screen readers get the diagram's text as its label (an SVG of boxes and arrows reads as nothing useful).
// A diagram that can't be drawn stays as text; only the author's preview says so (a learner can't fix it).

const props = defineProps<{ source: string }>();

const authorView = inject(AUTHOR_VIEW, false);
const target = useTemplateRef<HTMLElement>("target");
const failed = ref(false);
const colorMode = useColorMode();

/**
 * Loads Mermaid. `import.meta.client` is false when the server bundle is built, so the bundler drops the import and
 * Mermaid (about 1 MB of diagram code) never reaches the Worker.
 */
async function loadMermaid() {
  if (!import.meta.client) throw new Error("Mermaid runs in the browser only");
  return (await import("mermaid")).default;
}

async function drawNow() {
  const element = target.value;
  if (!element) return;
  element.textContent = props.source;
  element.removeAttribute("data-processed");
  failed.value = false;
  try {
    const mermaid = await loadMermaid();
    mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme: colorMode.value === "dark" ? "dark" : "default" });
    await mermaid.run({ nodes: [element], suppressErrors: false });
  } catch {
    element.textContent = props.source;
    failed.value = true;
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
    class="my-5"
    data-testid="mermaid"
  >
    <pre
      ref="target"
      class="overflow-x-auto border border-default bg-default p-4 text-sm"
      aria-hidden="true"
    >{{ source }}</pre>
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
