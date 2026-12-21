<script setup lang="ts">
import { IMAGE_WIDTH_PATTERN } from "#shared/documents";

// An uploaded lesson image. The server only keeps this lesson's own images, with alt text (decision 0046), and a width
// in percent of the text (0063), checked again here as the page checks the rest of a stored tree.
const props = defineProps<{ src: string; alt: string; title?: string; width?: string }>();
const size = computed(() => (props.width !== undefined && IMAGE_WIDTH_PATTERN.test(props.width) ? { width: `${props.width}%` } : undefined));
</script>

<template>
  <img
    :src="src"
    :alt="alt"
    :title="title"
    :style="size"
    loading="lazy"
    decoding="async"
    class="my-5 h-auto max-w-full border border-default"
  >
</template>
