<script setup lang="ts">
import type { AdminApplicationListView } from "#shared/contracts/admin";
import { formatDay } from "~/utils/day";
import { rpcErrorCode, useRpc } from "~/utils/rpc";
import AdminPager from "./AdminPager.vue";
import { ADMIN_ONLY, APPLICATION_BADGES, adminErrorMessage } from "~/features/admin/utils/messages";

// Author requests, 25 a page, waiting ones first (M27): the "Requests" tab of the Authors page. The server decides who is
// an admin: anyone else gets 403 and sees only the message.

/** An admin's answer came: the page may show the form to make an author. */
const emit = defineEmits<{ loaded: [] }>();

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
    if (request !== asked) return;
    data.value = answer;
    emit("loaded");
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

// Leaving the tab or the page changes the address too: only this list's own address reads again.
watch(page, () => {
  if (route.path === "/admin/authors" && route.query.view === "requests") void load();
});
onMounted(load);
defineExpose({ load });
</script>

<template>
  <UAlert
    v-if="blocked"
    color="warning"
    variant="subtle"
    :title="ADMIN_ONLY"
    data-testid="admin-only"
  />
  <section
    v-else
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
    <AdminPager
      v-if="data"
      :page="data.page"
      :page-count="data.pageCount"
    />
  </section>
</template>
