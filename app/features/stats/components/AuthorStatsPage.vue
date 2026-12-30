<script setup lang="ts">
import type { StatsOverview } from "#shared/contracts/stats";
import { useAuthorErrors } from "~/features/authoring";
import AuthorStatsCards from "./AuthorStatsCards.vue";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// Author stats (plan M13). The author area is SPA (routeRules); the server allows only the author, this page only
// explains its answer.

const { report, messageFor } = useAuthorErrors();
const stats = ref<StatsOverview | null>(null);
const loading = ref(true);
const blocked = ref<string | null>(null);
/** Any other failed load (network, server error): shown with a retry instead of an empty page. */
const loadError = ref<string | null>(null);

async function load() {
  loading.value = true;
  loadError.value = null;
  try {
    stats.value = await useRpc().stats.overview();
  } catch (error) {
    const code = rpcErrorCode(error);
    if (code === "FORBIDDEN") blocked.value = messageFor(error);
    else if (code === "UNAUTHENTICATED") await report(error);
    else loadError.value = messageFor(error);
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<template>
  <UContainer>
    <AuthorPageHeader
      compact
      title="Stats"
      description="All-time numbers. Learners who deleted their account are not counted."
    />

    <LoadingSkeleton
      v-if="loading"
      label="Loading stats"
      data-testid="stats-loading"
    >
      <SkeletonTiles
        :count="4"
        class="mb-6 grid-cols-2 lg:grid-cols-4"
      />
      <USkeleton class="mb-3 h-5 w-24 motion-reduce:animate-none" />
      <div class="grid gap-4 md:grid-cols-2">
        <div
          v-for="card in 2"
          :key="card"
          class="space-y-4 border border-default bg-default p-4"
        >
          <USkeleton class="h-5 w-1/2 motion-reduce:animate-none" />
          <div class="grid grid-cols-3 gap-3">
            <USkeleton
              v-for="number in 3"
              :key="number"
              class="h-10 motion-reduce:animate-none"
            />
          </div>
          <USkeleton class="h-6 motion-reduce:animate-none" />
        </div>
      </div>
    </LoadingSkeleton>
    <UAlert
      v-else-if="blocked"
      color="error"
      variant="subtle"
      :title="blocked"
    />
    <div v-else-if="loadError">
      <UAlert
        color="error"
        variant="subtle"
        role="alert"
        :title="loadError"
        data-testid="stats-load-error"
      />
      <UButton
        class="mt-3"
        color="neutral"
        variant="outline"
        data-testid="stats-retry"
        @click="load"
      >
        Try again
      </UButton>
    </div>
    <AuthorStatsCards
      v-else-if="stats"
      :stats="stats"
    />
  </UContainer>
</template>
