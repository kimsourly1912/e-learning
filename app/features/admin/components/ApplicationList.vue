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
const groups = computed(() => {
  const applications = data.value?.applications ?? [];
  return [
    { label: "Awaiting review", pending: true, items: applications.filter((application) => application.status === "pending") },
    { label: "Past requests", pending: false, items: applications.filter((application) => application.status !== "pending") },
  ].filter((group) => group.items.length > 0);
});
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
        Review queue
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
    <div
      v-else-if="data && data.applications.length === 0"
      class="flex flex-col items-center gap-3 border border-dashed border-default bg-default px-6 py-10 text-center text-muted"
    >
      <AdminEmptyIllustration scene="requests" />
      <p>{{ data.page > 1 ? "Nothing on this page." : "No requests yet." }}</p>
    </div>
    <div
      v-else-if="data"
      class="space-y-4 transition-opacity motion-reduce:transition-none"
      :class="loading ? 'opacity-60' : ''"
      :aria-busy="loading"
      data-testid="application-list"
    >
      <div
        v-for="group in groups"
        :key="group.label"
      >
        <h3
          v-if="groups.length > 1 || !group.pending"
          class="mb-2 text-2xs font-medium uppercase tracking-label text-muted"
        >
          {{ group.label }}
        </h3>
        <ul
          :aria-label="group.label"
          class="divide-y divide-default border border-default bg-default"
        >
          <li
            v-for="application in group.items"
            :key="application.id"
          >
            <NuxtLink
              :to="`/admin/applications/${application.id}`"
              class="group grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 border-s-2 px-4 py-3 hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary sm:grid-cols-[minmax(0,1fr)_auto_auto]"
              :class="group.pending ? 'border-s-secondary' : 'border-s-transparent'"
            >
              <div class="col-span-2 min-w-0 sm:col-span-1">
                <p class="font-semibold wrap-anywhere text-highlighted">{{ application.publicName }}</p>
                <p class="mt-0.5 text-xs text-muted tabular-nums">Sent {{ formatDay(application.createdAt) }}</p>
              </div>
              <UBadge
                :color="APPLICATION_BADGES[application.status].color"
                :label="APPLICATION_BADGES[application.status].label"
                variant="subtle"
                class="justify-self-start"
              />
              <span
                class="inline-flex items-center gap-1.5 text-xs font-medium"
                :class="group.pending ? 'text-accent' : 'text-muted group-hover:text-highlighted'"
              >
                {{ group.pending ? "Review request" : "View request" }}
                <UIcon name="i-lucide-arrow-right" class="size-4" aria-hidden="true" />
              </span>
            </NuxtLink>
          </li>
        </ul>
      </div>
    </div>
    <AdminPager
      v-if="data"
      :page="data.page"
      :page-count="data.pageCount"
    />
  </section>
</template>
