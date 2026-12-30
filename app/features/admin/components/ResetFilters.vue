<script setup lang="ts">
// Every filter, the search and the page back to their start in one step: one history entry, so Back brings them back.
// A page shows it only while something is filtered.

const route = useRoute();
const router = useRouter();
</script>

<template>
  <UButton
    color="neutral"
    variant="ghost"
    icon="i-lucide-rotate-ccw"
    label="Reset filters"
    @click="router.push({ path: route.path, query: {} })"
  />
</template>
