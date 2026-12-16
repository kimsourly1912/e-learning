<script setup lang="ts">
// A `mermaid` code block, drawn in the browser only (decision 0046). The server and the first paint show the diagram
// text; after mounting, Mermaid is loaded (a dynamic import, so no other page pays for it) in strict mode, which
// sanitizes its own SVG and turns off click handlers and HTML labels. The text is only ever put in as text.

const props = defineProps<{ source: string }>();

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

async function draw() {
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
    // A diagram Mermaid can't read stays as its text, with a note for the author.
    element.textContent = props.source;
    failed.value = true;
  }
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
    >{{ source }}</pre>
    <figcaption
      v-if="failed"
      class="mt-1 text-xs text-error"
      role="alert"
    >
      This diagram could not be drawn. Check its text.
    </figcaption>
  </figure>
</template>
