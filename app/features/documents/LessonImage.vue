<script setup lang="ts">
// An uploaded lesson image. The server only keeps this lesson's own images, with alt text (decision 0046).
defineProps<{ src: string; alt: string; title?: string }>();
</script>

<template>
  <img
    :src="src"
    :alt="alt"
    :title="title"
    loading="lazy"
    decoding="async"
    class="my-5 h-auto max-w-full border border-default"
  >
</template>
