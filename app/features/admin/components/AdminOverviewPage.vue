<script setup lang="ts">
import RecentActivity from "./RecentActivity.vue";
import { useAdminOverview } from "~/features/admin/composables/useAdminOverview";
import { ADMIN_ONLY, adminErrorMessage } from "~/features/admin/utils/messages";

// What waits for the admin, the site in four numbers and the newest activity. The numbers come first on a wide screen. The admin layout asks for the counts; the server decides who
// is an admin, and a refused account is told so here, with no number.

const route = useRoute();
const { stats, failure, load } = useAdminOverview();

watch(failure, (code) => {
  if (code === "UNAUTHENTICATED") void navigateTo({ path: "/sign-in", query: { returnTo: route.fullPath } });
}, { immediate: true });

const refused = computed(() => failure.value === "FORBIDDEN" || failure.value === "UNAUTHENTICATED");

/** Only what has something waiting. */
const waiting = computed(() => {
  const current = stats.value;
  if (!current) return [];
  return [
    { label: "Author requests", value: current.pendingApplications, one: "author request", many: "author requests", icon: "i-lucide-user-plus", to: "/admin/authors?view=requests" },
    { label: "Course reports", value: current.openCourseReports, one: "course report", many: "course reports", icon: "i-lucide-flag", to: "/admin/reports" },
    { label: "Nickname reports", value: current.openNicknameReports, one: "nickname report", many: "nickname reports", icon: "i-lucide-message-square-warning", to: "/admin/reports?tab=nicknames" },
  ].filter((row) => row.value > 0);
});

const counts = computed(() => {
  const current = stats.value;
  if (!current) return [];
  return [
    { label: "Active authors", value: current.accounts.activeAuthors, icon: "i-lucide-square-pen", to: "/admin/authors" },
    { label: "Published courses", value: current.courses.openToLearners, icon: "i-lucide-book-open", to: "/admin/courses?state=published" },
    { label: "Learners", value: current.learners, icon: "i-lucide-users", to: "/admin/users" },
    { label: "Certificates", value: current.certificates, icon: "i-lucide-award", to: "/admin/certificates" },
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
        :count="4"
        class="grid-cols-2 sm:grid-cols-4"
      />
      <SkeletonRows
        :rows="3"
        class="mt-6"
      />
    </LoadingSkeleton>
    <div
      v-else-if="stats"
      class="grid gap-6 lg:grid-cols-2"
    >
      <section aria-labelledby="waiting-heading">
        <h2
          id="waiting-heading"
          class="text-base font-semibold"
        >
          Waiting for you
        </h2>
        <p
          v-if="waiting.length === 0"
          class="mt-3 flex items-center gap-3 border border-default bg-default p-4 text-sm"
          data-testid="nothing-waiting"
        >
          <AdminEmptyIllustration scene="inbox" marker="check" compact />
          You're all caught up.
        </p>
        <ul
          v-else
          class="mt-3 divide-y divide-default border border-default bg-default"
        >
          <li
            v-for="row in waiting"
            :key="row.label"
            class="flex items-center gap-3 p-4 text-sm"
            :data-testid="`stat-${row.label}`"
          >
            <UIcon
              :name="row.icon"
              class="size-5 shrink-0 text-accent"
            />
            <p class="min-w-0 flex-1 font-medium tabular-nums">
              {{ row.value }} {{ row.value === 1 ? row.one : row.many }} to review
            </p>
            <UButton
              :to="row.to"
              size="sm"
              color="neutral"
              variant="outline"
              label="Review"
              :aria-label="`Review ${row.many}`"
            />
          </li>
        </ul>
      </section>
      <section
        aria-labelledby="site-heading"
        class="lg:order-first lg:col-span-2"
      >
        <h2
          id="site-heading"
          class="text-base font-semibold"
        >
          The site now
        </h2>
        <!-- The 1px gaps over the border colour are the lines between the four. -->
        <ul class="mt-3 grid grid-cols-2 gap-px border border-default bg-border sm:grid-cols-4">
          <li
            v-for="count in counts"
            :key="count.label"
            class="bg-default"
            :data-testid="`stat-${count.label}`"
          >
            <NuxtLink
              :to="count.to"
              class="flex h-full items-center gap-3 p-4 hover:bg-muted"
            >
              <UIcon
                :name="count.icon"
                class="size-5 shrink-0 text-muted"
              />
              <span class="min-w-0">
                <span class="block text-xl font-semibold tabular-nums">{{ count.value }}</span>
                <span class="block text-xs text-muted">{{ count.label }}</span>
              </span>
            </NuxtLink>
          </li>
        </ul>
      </section>
      <RecentActivity />
    </div>
  </div>
</template>
