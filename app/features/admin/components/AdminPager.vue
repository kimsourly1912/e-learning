<script setup lang="ts">
// Previous and Next under an admin list. The page is in the address, so each one is a link.

const props = defineProps<{ page: number; pageCount: number }>();
const route = useRoute();

const to = (page: number) => ({ path: route.path, query: { ...route.query, page: page > 1 ? page : undefined } });
</script>

<template>
  <nav
    v-if="props.pageCount > 1 || props.page > 1"
    class="mt-3 flex items-center justify-between gap-2"
    aria-label="Pages"
  >
    <UButton
      color="neutral"
      variant="outline"
      size="sm"
      label="Previous"
      :disabled="props.page <= 1"
      :to="to(props.page - 1)"
      data-testid="page-previous"
    />
    <p class="text-xs text-muted tabular-nums">
      Page {{ props.page }} of {{ Math.max(1, props.pageCount) }}
    </p>
    <UButton
      color="neutral"
      variant="outline"
      size="sm"
      label="Next"
      :disabled="props.page >= props.pageCount"
      :to="to(props.page + 1)"
      data-testid="page-next"
    />
  </nav>
</template>
