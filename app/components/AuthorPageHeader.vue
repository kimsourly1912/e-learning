<script setup lang="ts">
// The top of every author page: an optional back link, the page title with its badges, a help line and the page's
// actions on the right (they drop under the title on a narrow screen).

defineProps<{
  title: string;
  description?: string;
  back?: { to: string; label: string };
}>();
</script>

<template>
  <header class="mb-6">
    <NuxtLink
      v-if="back"
      :to="back.to"
      class="inline-flex items-center gap-1 text-sm text-muted hover:text-highlighted"
    >
      <UIcon
        name="i-lucide-arrow-left"
        class="size-4"
      />
      {{ back.label }}
    </NuxtLink>
    <div
      class="flex flex-wrap items-start justify-between gap-x-6 gap-y-3"
      :class="back ? 'mt-2' : undefined"
    >
      <div class="min-w-0">
        <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 class="text-3xl font-semibold tracking-tight break-words">
            {{ title }}
          </h1>
          <slot name="badges" />
        </div>
        <p
          v-if="description"
          class="mt-1 max-w-2xl text-sm text-muted"
        >
          {{ description }}
        </p>
        <slot name="meta" />
      </div>
      <div
        v-if="$slots.actions"
        class="flex flex-wrap items-center gap-2"
      >
        <slot name="actions" />
      </div>
    </div>
  </header>
</template>
