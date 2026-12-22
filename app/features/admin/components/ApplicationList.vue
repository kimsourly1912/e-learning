<script setup lang="ts">
import type { AdminApplicationListView } from "#shared/contracts/admin";
import { formatDay } from "~/utils/day";
import { rpcErrorCode, useRpc } from "~/utils/rpc";
import GrantAuthorForm from "./GrantAuthorForm.vue";
import { ADMIN_ONLY, APPLICATION_BADGES, adminErrorMessage } from "~/features/admin/utils/messages";

// Author requests, 25 a page, waiting ones first (M27), and making an author by email. The server decides who is an
// admin: anyone else gets 403 and sees only the message.

const rpc = useRpc();
const route = useRoute();

const data = ref<AdminApplicationListView | null>(null);
const blocked = ref(false);
const problem = ref<string | null>(null);
const loading = ref(true);

const page = computed(() => {
  const wanted = Number(route.query.page);
  return Number.isInteger(wanted) && wanted > 0 && wanted <= 10_000 ? wanted : 1;
});

/** Only the newest page asked for may show. */
let asked = 0;

async function load() {
  const request = ++asked;
  loading.value = true;
  problem.value = null;
  try {
    const answer = await rpc.admin.application.list({ page: page.value });
    if (request === asked) data.value = answer;
  } catch (error) {
    if (request !== asked) return;
    const code = rpcErrorCode(error);
    if (code === "UNAUTHENTICATED") await navigateTo({ path: "/sign-in", query: { returnTo: route.fullPath } });
    else if (code === "FORBIDDEN") blocked.value = true;
    else problem.value = adminErrorMessage(code);
  } finally {
    if (request === asked) loading.value = false;
  }
}

watch(page, load);
onMounted(load);
</script>

<template>
  <UAlert
    v-if="blocked"
    color="warning"
    variant="subtle"
    :title="ADMIN_ONLY"
    data-testid="admin-only"
  />
  <div
    v-else
    class="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]"
  >
    <section
      class="min-w-0"
      aria-labelledby="requests-heading"
    >
      <div class="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2
          id="requests-heading"
          class="text-base font-semibold"
        >
          Requests
        </h2>
        <p
          v-if="data"
          class="text-xs text-muted tabular-nums"
          data-testid="pending-count"
        >
          {{ data.pendingCount }} waiting
        </p>
      </div>
      <UAlert
        v-if="problem"
        class="mb-3"
        color="error"
        variant="subtle"
        :title="problem"
        :actions="[{ label: 'Try again', color: 'neutral', variant: 'outline', onClick: load }]"
      />
      <LoadingSkeleton
        v-if="loading && !data"
        label="Loading requests"
      >
        <SkeletonRows
          :rows="3"
          badge
        />
      </LoadingSkeleton>
      <p
        v-else-if="data && data.applications.length === 0"
        class="border border-dashed border-default bg-default px-6 py-10 text-center text-muted"
      >
        {{ data.page > 1 ? "Nothing on this page." : "No requests yet." }}
      </p>
      <ul
        v-else-if="data"
        class="divide-y divide-default border border-default bg-default"
        data-testid="application-list"
      >
        <li
          v-for="application in data.applications"
          :key="application.id"
          class="relative flex items-center gap-3 p-4 hover:bg-muted"
        >
          <div class="min-w-0 flex-1">
            <NuxtLink
              :to="`/admin/applications/${application.id}`"
              class="font-medium break-words after:absolute after:inset-0 hover:underline"
            >
              {{ application.publicName }}
            </NuxtLink>
            <p class="text-xs text-muted">
              Sent {{ formatDay(application.createdAt) }}
            </p>
          </div>
          <UBadge
            :color="APPLICATION_BADGES[application.status].color"
            :label="APPLICATION_BADGES[application.status].label"
            variant="subtle"
          />
          <UIcon
            name="i-lucide-chevron-right"
            class="size-4 shrink-0 text-muted"
          />
        </li>
      </ul>
      <nav
        v-if="data && (data.pageCount > 1 || data.page > 1)"
        class="mt-3 flex items-center justify-between gap-2"
        aria-label="Pages"
      >
        <UButton
          color="neutral"
          variant="outline"
          size="sm"
          label="Previous"
          :disabled="data.page <= 1"
          :to="{ path: '/admin', query: { page: data.page - 1 } }"
        />
        <p class="text-xs text-muted tabular-nums">
          Page {{ data.page }} of {{ Math.max(1, data.pageCount) }}
        </p>
        <UButton
          color="neutral"
          variant="outline"
          size="sm"
          label="Next"
          :disabled="data.page >= data.pageCount"
          :to="{ path: '/admin', query: { page: data.page + 1 } }"
        />
      </nav>
    </section>

    <section
      v-if="data"
      class="border border-default bg-default p-5"
      aria-labelledby="grant-heading"
    >
      <h2
        id="grant-heading"
        class="text-base font-semibold"
      >
        Make an author
      </h2>
      <p class="mt-1 text-sm text-muted">
        For someone you already know: no request needed. Their account needs a verified email.
      </p>
      <GrantAuthorForm
        class="mt-4"
        @granted="load"
      />
    </section>
  </div>
</template>
