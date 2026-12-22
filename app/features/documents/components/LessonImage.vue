<script setup lang="ts">
import { IMAGE_WIDTH_PATTERN } from "#shared/documents";
import { pictureSizeOf } from "#shared/pictures";

// An uploaded lesson image. The server only keeps this lesson's own images, with alt text (decision 0046), and a width
// in percent of the text (0063), checked again here as the page checks the rest of a stored tree. The picture's own width and height come from its
// address (0076), so its place is kept while it loads; an old address has none.
const props = defineProps<{ src: string; alt: string; title?: string; width?: string }>();
const pixels = computed(() => pictureSizeOf(props.src));
const size = computed(() => (props.width !== undefined && IMAGE_WIDTH_PATTERN.test(props.width) ? { width: `${props.width}%` } : undefined));
</script>

<template>
  <img
    :src="src"
    :alt="alt"
    :title="title"
    :width="pixels?.width"
    :height="pixels?.height"
    :style="size"
    loading="lazy"
    decoding="async"
    class="my-5 h-auto max-w-full border border-default"
  >
</template>
