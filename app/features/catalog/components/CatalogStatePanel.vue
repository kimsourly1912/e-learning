<script setup lang="ts">
defineProps<{
  kind: "empty" | "search" | "category" | "error";
  title: string;
  description: string;
}>();

// Picked at run time, so each name is also listed under icon.clientBundle in nuxt.config.ts.
const icons = {
  empty: "i-lucide-book-open",
  search: "i-lucide-search",
  category: "i-lucide-folder-search",
  error: "i-lucide-circle-alert",
} as const;
</script>

<template>
  <div
    class="grid content-center justify-items-center border border-default bg-default px-4 py-8 text-center"
    :class="kind === 'empty' ? 'empty-catalog min-h-66' : 'min-h-60'"
    data-testid="catalog-message"
  >
    <span class="mb-3.5 grid size-11.5 place-items-center border border-secondary/25 bg-secondary/10 text-accent">
      <UIcon
        :name="icons[kind]"
        class="size-5.5"
        aria-hidden="true"
      />
    </span>
    <h2 class="text-lg font-semibold tracking-tight">
      {{ title }}
    </h2>
    <p class="mt-1 max-w-prose wrap-anywhere text-sm text-muted">
      {{ description }}
    </p>
    <div
      v-if="$slots.actions"
      class="mt-4 flex flex-wrap justify-center gap-2"
    >
      <slot name="actions" />
    </div>
  </div>
</template>

<style scoped>
.empty-catalog {
  background-image: radial-gradient(
    ellipse 16rem 7rem at 50% 12%,
    color-mix(in srgb, var(--ui-color-secondary-500) 8%, transparent),
    transparent
  );
}
</style>
