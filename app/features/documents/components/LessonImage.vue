<script setup lang="ts">
import { IMAGE_WIDTH_PATTERN } from "#shared/documents";
import { pictureSizeOf } from "#shared/pictures";

// An uploaded lesson image. The server only keeps this lesson's own images, with alt text (decision 0046), and a width
// in percent of the text (0063), checked again here as the page checks the rest of a stored tree. The picture's own width and height come from its
// address (0076), so its place is kept while it loads; an old address has none. A title shows as a caption (0065). The
// image sits in a paragraph, where only inline elements are valid: spans drawn as blocks, never a figure.
const props = defineProps<{ src: string; alt: string; title?: string; width?: string }>();
const pixels = computed(() => pictureSizeOf(props.src));
const size = computed(() => (props.width !== undefined && IMAGE_WIDTH_PATTERN.test(props.width) ? { width: `${props.width}%` } : undefined));
const caption = computed(() => props.title?.trim() ?? "");
</script>

<template>
  <!-- As wide as the picture: the caption adds no width of its own (w-0), then fills what the picture takes. -->
  <span
    v-if="caption"
    class="my-5 block w-fit max-w-full"
    :style="size"
    data-testid="lesson-image"
  >
    <img
      :src="src"
      :alt="alt"
      :width="pixels?.width"
      :height="pixels?.height"
      loading="lazy"
      decoding="async"
      class="h-auto max-w-full border border-default"
      :class="size ? 'w-full' : ''"
    >
    <span
      class="mt-2 block w-0 min-w-full text-sm font-normal wrap-break-word text-muted"
      data-testid="lesson-image-caption"
    >{{ caption }}</span>
  </span>
  <img
    v-else
    :src="src"
    :alt="alt"
    :width="pixels?.width"
    :height="pixels?.height"
    :style="size"
    loading="lazy"
    decoding="async"
    class="my-5 h-auto max-w-full border border-default"
  >
</template>
