<script setup lang="ts">
import type { StatsOverview } from "#shared/contracts/stats";
import { useAuthorErrors } from "~/features/authoring";
import { AuthorStatsTable } from "~/features/stats";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// Author stats (plan M13). The author area is SPA (routeRules); the server allows only the author, this page only
// explains its answer.

definePageMeta({ layout: "author", middleware: "signed-in" });
useSeoMeta({ title: "Stats · E-learning", robots: "noindex" });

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
  <UContainer class="max-w-5xl">
    <AuthorPageHeader
      title="Stats"
      :back="{ to: '/author', label: 'Author area' }"
      description="All-time numbers. Learners who deleted their account are not counted."
    />

    <LoadingSkeleton
      v-if="loading"
      label="Loading stats"
      data-testid="stats-loading"
    >
      <SkeletonTiles
        :count="3"
        class="mb-4 grid-cols-1 sm:grid-cols-3"
      />
      <div class="border border-default bg-default">
        <div class="flex gap-4 border-b border-default bg-muted px-4 py-3 max-sm:hidden">
          <USkeleton class="h-3 w-1/3 motion-reduce:animate-none" />
          <USkeleton
            v-for="column in 3"
            :key="column"
            class="ms-auto h-3 w-16 motion-reduce:animate-none"
          />
        </div>
        <div class="divide-y divide-default">
          <div
            v-for="row in 3"
            :key="row"
            class="flex items-center gap-4 px-4 py-3"
          >
            <USkeleton class="h-4 w-1/3 motion-reduce:animate-none" />
            <USkeleton
              v-for="column in 3"
              :key="column"
              class="ms-auto h-4 w-10 motion-reduce:animate-none"
            />
          </div>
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
    <AuthorStatsTable
      v-else-if="stats"
      :stats="stats"
    />
  </UContainer>
</template>
