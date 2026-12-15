<script setup lang="ts">
// Placeholder boxes while an author page loads, in place of a bare "Loading…" line. Screen readers hear the label.

withDefaults(defineProps<{ rows?: number }>(), { rows: 3 });
</script>

<template>
  <div
    class="space-y-4"
    role="status"
    aria-label="Loading"
  >
    <div
      v-for="row in rows"
      :key="row"
      class="space-y-3 border border-default bg-default p-5"
    >
      <USkeleton class="h-4 w-1/3" />
      <USkeleton class="h-3 w-3/4" />
      <USkeleton class="h-3 w-1/2" />
    </div>
  </div>
</template>
