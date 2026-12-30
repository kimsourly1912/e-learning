<script setup lang="ts">
import ResetFilters from "./ResetFilters.vue";
import type AdminEmptyIllustration from "~/components/AdminEmptyIllustration.vue";

// An admin list with no rows. A page past the end (the last row was dealt with, or an old link) leads back to the first
// one; filters that match nothing can be reset; otherwise the slot says what the empty list means.

const props = defineProps<{
  /** On the sentence, for tests. */
  testid: string;
  page: number;
  scene: InstanceType<typeof AdminEmptyIllustration>["$props"]["scene"];
  filtered?: boolean;
  done?: boolean;
}>();
const route = useRoute();
const marker = computed(() => {
  if (props.page > 1) return undefined;
  if (props.filtered) return "search";
  if (props.done) return "check";
  return undefined;
});
</script>

<template>
  <div class="flex flex-col items-center gap-3 border border-dashed border-default bg-default px-6 py-10 text-center text-muted">
    <AdminEmptyIllustration
      :scene="scene"
      :marker="marker"
    />
    <p
      class="wrap-anywhere"
      :data-testid="testid"
    >
      <template v-if="page > 1">
        Nothing on this page.
      </template>
      <slot v-else />
    </p>
    <UButton
      v-if="page > 1"
      color="neutral"
      variant="outline"
      label="Go to the first page"
      :to="{ path: route.path, query: { ...route.query, page: undefined } }"
      data-testid="first-page"
    />
    <ResetFilters v-else-if="filtered" />
  </div>
</template>
