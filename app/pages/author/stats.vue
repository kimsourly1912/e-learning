<script setup lang="ts">
import type { StatsOverview } from "#shared/contracts/stats";
import { useAuthorErrors } from "~/features/authoring";
import { AuthorStatsTable } from "~/features/stats";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// Author stats (plan M13). The author area is SPA (routeRules); the server allows only the author, this page only
// explains its answer.

definePageMeta({ layout: "author" });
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
    <NuxtLink
      to="/author"
      class="text-sm text-muted hover:text-default"
    >
      ← Author area
    </NuxtLink>
    <h1 class="mt-2 text-3xl font-semibold tracking-tight">
      Stats
    </h1>
    <p class="mt-1 text-sm text-muted">
      All-time numbers. Learners who deleted their account are not counted.
    </p>

    <p
      v-if="loading"
      class="mt-6 text-muted"
    >
      Loading…
    </p>
    <UAlert
      v-else-if="blocked"
      class="mt-6"
      color="error"
      variant="subtle"
      :title="blocked"
    />
    <div
      v-else-if="loadError"
      class="mt-6"
    >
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
      class="mt-6"
      :stats="stats"
    />
  </UContainer>
</template>
