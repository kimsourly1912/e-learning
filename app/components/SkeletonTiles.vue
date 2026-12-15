<script setup lang="ts">
// Placeholder for a row of number tiles (points, stats). Put it inside a LoadingSkeleton; set the grid columns with
// a class, the same ones the real tiles use.

withDefaults(defineProps<{ count?: number }>(), { count: 4 });
</script>

<template>
  <div class="grid gap-4">
    <div
      v-for="tile in count"
      :key="tile"
      class="space-y-2 border border-default bg-default p-4"
    >
      <USkeleton class="h-3 w-20 motion-reduce:animate-none" />
      <USkeleton class="h-7 w-16 motion-reduce:animate-none" />
    </div>
  </div>
</template>
