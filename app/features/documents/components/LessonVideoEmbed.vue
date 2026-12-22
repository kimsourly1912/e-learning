<script setup lang="ts">
import { EMBEDS_ALLOWED } from "~/features/documents/utils/embeds";

// `::video-embed` (decision 0046): a play button first, the YouTube or Vimeo player only after a click, so a page with
// three videos doesn't load three players. `id` is the video id, checked on the server against the provider's pattern;
// it is never an HTML id. YouTube's thumbnail waits for M16 (the CSP of the player pages doesn't allow its host).

const props = defineProps<{ provider: string; id: string; title?: string }>();

const loaded = ref(false);
const embedsAllowed = inject(EMBEDS_ALLOWED, true);
const providerName = computed(() => (props.provider === "vimeo" ? "Vimeo" : "YouTube"));
const heading = computed(() => props.title || `${providerName.value} video`);
// The same hosts as the player pages' CSP: YouTube's privacy-enhanced player and Vimeo's player.
const src = computed(() =>
  props.provider === "vimeo"
    ? `https://player.vimeo.com/video/${encodeURIComponent(props.id)}?dnt=1&autoplay=1`
    : `https://www.youtube-nocookie.com/embed/${encodeURIComponent(props.id)}?rel=0&autoplay=1`,
);
</script>

<template>
  <figure
    class="my-5"
    data-testid="video-embed"
  >
    <iframe
      v-if="loaded && embedsAllowed"
      :src="src"
      :title="heading"
      class="aspect-video w-full border border-default"
      allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
      referrerpolicy="strict-origin-when-cross-origin"
      sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
    />
    <UButton
      v-else-if="embedsAllowed"
      color="neutral"
      variant="outline"
      icon="i-lucide-circle-play"
      block
      class="aspect-video flex-col"
      :label="heading"
      :aria-label="`Play video: ${heading}`"
      data-testid="video-embed-play"
      @click="loaded = true"
    />
    <p
      v-else
      class="flex aspect-video flex-col items-center justify-center gap-2 border border-default bg-muted p-4 text-sm text-muted"
      data-testid="video-embed-preview"
    >
      <UIcon
        name="i-lucide-circle-play"
        class="size-8"
      />
      <span>{{ heading }} ({{ providerName }})</span>
      <span class="text-xs">The video plays in the lesson.</span>
    </p>
  </figure>
</template>
