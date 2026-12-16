<script setup lang="ts">
import LessonMermaid from "./LessonMermaid.vue";

// Our own light code block (decision 0046), in place of Nuxt UI's ProsePre: an optional filename, a copy button and
// the lines the server highlighted. The slot holds the tree's `code` element, rendered as it is (token spans with
// their own `--shiki-light` / `--shiki-dark` styles, written by the server); `code` is the plain text for copying.
// A `mermaid` block is a diagram, drawn in the browser.

const props = defineProps<{ code: string; language?: string; filename?: string; highlights?: number[] }>();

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
    // The browser refused (no permission): nothing to tell the learner; the text can still be selected.
  }
}

onBeforeUnmount(() => clearTimeout(resetTimer));
</script>

<template>
  <LessonMermaid
    v-if="language === 'mermaid'"
    :source="code"
  />
  <div
    v-else
    class="my-5 border border-default bg-default"
    data-testid="code-block"
  >
    <p
      v-if="filename"
      class="border-b border-default px-4 py-2 text-xs text-muted"
      data-testid="code-filename"
    >
      {{ filename }}
    </p>
    <div class="relative">
      <pre
        class="shiki-code overflow-x-auto p-4 pr-12 text-sm leading-6"
        tabindex="0"
      ><slot /></pre>
      <UButton
        color="neutral"
        variant="ghost"
        size="xs"
        class="absolute right-2 top-2"
        :icon="copied ? 'i-lucide-check' : 'i-lucide-copy'"
        :aria-label="copied ? 'Copied' : 'Copy code'"
        data-testid="code-copy"
        @click="copy"
      />
    </div>
  </div>
</template>
