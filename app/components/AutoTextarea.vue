<script setup lang="ts">
import { useResizeObserver } from "@vueuse/core";

// A text box as tall as its text: `rows` is the least it shows, `maxrows` (if set) the most before it scrolls. UTextarea
// measures only when the text changes, so a box in a hidden tab, or one whose width changed, kept the wrong height:
// this measures again each time the box gets a new width. Everything else is passed on to UTextarea.

const textarea = useTemplateRef("textarea");
let lastWidth = 0;

useResizeObserver(() => textarea.value?.textareaRef, ([entry]) => {
  const width = entry?.contentRect.width ?? 0;
  // Its own change of height comes here too: only a new width wraps the text differently.
  if (width === lastWidth) return;
  lastWidth = width;
  if (width > 0) textarea.value?.autoResize();
});
</script>

<template>
  <UTextarea
    ref="textarea"
    autoresize
  />
</template>
