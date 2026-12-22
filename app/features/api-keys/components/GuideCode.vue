<script setup lang="ts">
// A block of text to copy, for the API key guide and /course-format: selectable, with a Copy button (the same look as
// the lesson code block, without its highlighted tree). A command or a message the author uses; it never holds a real
// key.

const props = defineProps<{ code: string; label: string }>();

const copied = ref(false);
let resetTimer: ReturnType<typeof setTimeout> | undefined;

async function copy() {
  try {
    await navigator.clipboard.writeText(props.code);
    copied.value = true;
    clearTimeout(resetTimer);
    resetTimer = setTimeout(() => {
      copied.value = false;
    }, 2000);
  } catch {
    // The browser refused: the text is selectable, so it can still be copied by hand.
  }
}

onBeforeUnmount(() => clearTimeout(resetTimer));
</script>

<template>
  <div class="relative border border-default bg-default">
    <pre
      class="overflow-x-auto p-4 pr-12 font-mono text-xs leading-6"
      tabindex="0"
      :aria-label="label"
      data-testid="guide-code"
    ><code>{{ code }}</code></pre>
    <UButton
      color="neutral"
      variant="ghost"
      size="xs"
      class="absolute right-2 top-2"
      :icon="copied ? 'i-lucide-check' : 'i-lucide-copy'"
      :aria-label="copied ? 'Copied' : `Copy: ${label}`"
      data-testid="guide-copy"
      @click="copy"
    />
  </div>
</template>
