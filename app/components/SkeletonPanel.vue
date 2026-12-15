<script setup lang="ts">
// Placeholder for a bordered form box: a heading, an optional line of help text, labelled fields and a button.
// Put it inside a LoadingSkeleton. columns: 2 lays the fields out in two columns from md up, like the course form.
// textarea: one tall field after the others.

withDefaults(defineProps<{
  fields?: number;
  columns?: 1 | 2;
  description?: boolean;
  textarea?: boolean;
  button?: boolean;
}>(), { fields: 2, columns: 1, description: false, textarea: false, button: true });
</script>

<template>
  <div class="space-y-4 border border-default bg-default p-5">
    <USkeleton class="h-5 w-1/3 motion-reduce:animate-none" />
    <USkeleton
      v-if="description"
      class="h-3 w-3/4 motion-reduce:animate-none"
    />
    <div
      v-if="fields > 0"
      class="grid gap-4"
      :class="columns === 2 ? 'md:grid-cols-2' : ''"
    >
      <div
        v-for="field in fields"
        :key="field"
        class="space-y-2"
      >
        <USkeleton class="h-3 w-24 motion-reduce:animate-none" />
        <USkeleton class="h-9 w-full motion-reduce:animate-none" />
      </div>
    </div>
    <div
      v-if="textarea"
      class="space-y-2"
    >
      <USkeleton class="h-3 w-24 motion-reduce:animate-none" />
      <USkeleton class="h-32 w-full motion-reduce:animate-none" />
    </div>
    <USkeleton
      v-if="button"
      class="h-9 w-28 motion-reduce:animate-none"
    />
  </div>
</template>
