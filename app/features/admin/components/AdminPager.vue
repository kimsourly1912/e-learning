<script setup lang="ts">
import { useMediaQuery } from "@vueuse/core";

// The pages under an admin list: Previous, the numbers near this page with the first and the last, and Next. The page
// is in the address, so each one is a link.

const props = defineProps<{ page: number; pageCount: number }>();
const route = useRoute();
/** A phone shows no neighbours of the page, and arrows without words. */
const wide = useMediaQuery("(min-width: 40rem)");

const to = (page: number) => ({ path: route.path, query: { ...route.query, page: page > 1 ? page : undefined } });
</script>

<template>
  <UPagination
    v-if="props.pageCount > 1 || props.page > 1"
    as="nav"
    class="mt-4"
    aria-label="Pages"
    :page="props.page"
    :total="Math.max(1, props.pageCount)"
    :items-per-page="1"
    :sibling-count="wide ? 1 : 0"
    :to="to"
    :show-controls="false"
    show-edges
    size="sm"
    variant="ghost"
    active-color="neutral"
    :ui="{ list: 'justify-center', item: 'min-w-7 justify-center tabular-nums', ellipsis: 'text-muted' }"
    data-testid="pager"
  >
    <template #prev>
      <UButton
        color="neutral"
        variant="outline"
        size="sm"
        icon="i-lucide-chevron-left"
        :label="wide ? 'Previous' : undefined"
        aria-label="Previous page"
        class="me-1"
        :disabled="props.page <= 1"
        :to="props.page > 1 ? to(props.page - 1) : undefined"
        data-testid="page-previous"
      />
    </template>
    <template #next>
      <UButton
        color="neutral"
        variant="outline"
        size="sm"
        trailing-icon="i-lucide-chevron-right"
        :label="wide ? 'Next' : undefined"
        aria-label="Next page"
        class="ms-1"
        :disabled="props.page >= props.pageCount"
        :to="props.page < props.pageCount ? to(props.page + 1) : undefined"
        data-testid="page-next"
      />
    </template>
  </UPagination>
</template>
