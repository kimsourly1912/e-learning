<script setup lang="ts">
// The frame around a skeleton: screen readers hear the label, the grey boxes inside are empty and say nothing.
// Build the boxes in the default slot in the shape of the content they stand in for (USkeleton, SkeletonRows,
// SkeletonPanel, SkeletonTiles), so nothing jumps when the content arrives. A layout class (grid, space-y) on this
// component lays out the slot's boxes directly: the label is sr-only, so it takes no place in the layout.

withDefaults(defineProps<{ label?: string }>(), { label: "Loading" });
</script>

<template>
  <div role="status">
    <span class="sr-only">{{ label }}</span>
    <slot />
  </div>
</template>
