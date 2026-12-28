<script setup lang="ts">
import { useAdminOverview } from "~/features/admin/composables/useAdminOverview";
import { ADMIN_ONLY, adminErrorMessage } from "~/features/admin/utils/messages";

// What waits for the admin, then the site in four numbers. The admin layout asks for the counts; the server decides who
// is an admin, and a refused account is told so here, with no number.

const route = useRoute();
const { stats, failure, load } = useAdminOverview();

watch(failure, (code) => {
  if (code === "UNAUTHENTICATED") void navigateTo({ path: "/sign-in", query: { returnTo: route.fullPath } });
}, { immediate: true });

const refused = computed(() => failure.value === "FORBIDDEN" || failure.value === "UNAUTHENTICATED");

const waiting = computed(() => {
  const current = stats.value;
  if (!current) return [];
  return [
    { label: "Author requests", value: current.pendingApplications, to: "/admin/authors?view=requests" },
    { label: "Course reports", value: current.openCourseReports, to: "/admin/reports" },
    { label: "Nickname reports", value: current.openNicknameReports, to: "/admin/reports" },
  ];
});

const counts = computed(() => {
  const current = stats.value;
  if (!current) return [];
  return [
    { label: "Active authors", value: current.accounts.activeAuthors },
    { label: "Published courses", value: current.courses.openToLearners },
    { label: "Learners", value: current.learners },
    { label: "Certificates", value: current.certificates },
  ];
});
</script>

<template>
  <UAlert
    v-if="refused"
    color="warning"
    variant="subtle"
    :title="ADMIN_ONLY"
    data-testid="admin-only"
  />
  <div
    v-else
    class="space-y-6"
  >
    <UAlert
      v-if="failure"
      color="error"
      variant="subtle"
      :title="adminErrorMessage(failure)"
      role="alert"
      :actions="[{ label: 'Try again', color: 'neutral', variant: 'outline', onClick: load }]"
    />
    <LoadingSkeleton
      v-if="!stats && !failure"
      label="Loading the overview"
    >
      <SkeletonTiles
        :count="3"
        class="sm:grid-cols-3"
      />
      <SkeletonTiles
        :count="4"
        class="mt-6 grid-cols-2 sm:grid-cols-4"
      />
    </LoadingSkeleton>
    <template v-else-if="stats">
      <section aria-labelledby="waiting-heading">
        <h2
          id="waiting-heading"
          class="text-base font-semibold"
        >
          Waiting for you
        </h2>
        <p
          v-if="waiting.every((row) => row.value === 0)"
          class="mt-1 text-sm text-muted"
          data-testid="nothing-waiting"
        >
          Nothing is waiting for you.
        </p>
        <ul class="mt-3 grid gap-3 sm:grid-cols-3">
          <li
            v-for="row in waiting"
            :key="row.label"
            :data-testid="`stat-${row.label}`"
          >
            <NuxtLink
              :to="row.to"
              class="flex h-full items-center justify-between gap-3 border border-default bg-default p-4 text-sm hover:border-accented"
              :class="row.value > 0 ? 'border-s-3 border-s-secondary font-semibold' : 'text-muted'"
            >
              <span>{{ row.label }}</span>
              <span class="flex items-center gap-3">
                <span
                  class="text-2xl font-semibold tabular-nums"
                  :class="row.value > 0 ? 'text-highlighted' : ''"
                >{{ row.value }}</span>
                <UIcon
                  name="i-lucide-chevron-right"
                  class="size-4 shrink-0 text-muted"
                />
              </span>
            </NuxtLink>
          </li>
        </ul>
      </section>
      <section aria-labelledby="site-heading">
        <h2
          id="site-heading"
          class="text-base font-semibold"
        >
          The site now
        </h2>
        <ul class="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <li
            v-for="count in counts"
            :key="count.label"
            class="border border-default bg-default p-4"
            :data-testid="`stat-${count.label}`"
          >
            <p class="text-2xs font-medium uppercase tracking-label text-muted">
              {{ count.label }}
            </p>
            <p class="mt-1 text-2xl font-semibold tabular-nums">
              {{ count.value }}
            </p>
          </li>
        </ul>
      </section>
    </template>
  </div>
</template>
