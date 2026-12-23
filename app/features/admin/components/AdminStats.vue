<script setup lang="ts">
import type { AdminStatsView } from "#shared/contracts/admin";
import { rpcErrorCode, useRpc } from "~/utils/rpc";
import { adminErrorMessage } from "~/features/admin/utils/messages";

// The site's counts at the top of /admin (M28, decision 0078). A count links to its list where there is one. A refused
// account sees nothing here: the list below says why.

const rpc = useRpc();
const stats = ref<AdminStatsView | null>(null);
const problem = ref<string | null>(null);
const refused = ref(false);

async function load() {
  problem.value = null;
  try {
    stats.value = await rpc.admin.stats.overview();
  } catch (error) {
    const code = rpcErrorCode(error);
    if (code === "FORBIDDEN" || code === "UNAUTHENTICATED") refused.value = true;
    else problem.value = adminErrorMessage(code);
  }
}

interface Count {
  label: string;
  value: number;
  to?: string;
}

const groups = computed(() => {
  const current = stats.value;
  if (!current) return [];
  const { accounts, courses } = current;
  const users = "/admin/users";
  return [
    {
      title: "People",
      counts: [
        { label: "Accounts", value: accounts.total, to: users },
        { label: "Verified", value: accounts.verified },
        { label: "Admins", value: accounts.admins, to: `${users}?filter=admin` },
        { label: "Active authors", value: accounts.activeAuthors, to: `${users}?filter=author` },
        { label: "Revoked authors", value: accounts.revokedAuthors, to: `${users}?filter=author` },
        { label: "Suspended", value: accounts.suspended, to: `${users}?filter=suspended` },
        { label: "Learners", value: current.learners },
      ] satisfies Count[],
    },
    {
      title: "Courses and certificates",
      counts: [
        { label: "Published", value: courses.published, to: "/admin/courses?status=published" },
        { label: "Unpublished", value: courses.unpublished, to: "/admin/courses?status=unpublished" },
        { label: "Taken down", value: courses.takenDown, to: "/admin/courses?takenDown=yes" },
        { label: "Drafts", value: courses.draft },
        { label: "Certificates", value: current.certificates },
      ] satisfies Count[],
    },
    {
      title: "Waiting for you",
      counts: [
        { label: "Author requests", value: current.pendingApplications, to: "/admin" },
        { label: "Course reports", value: current.openCourseReports, to: "/admin/reports" },
        { label: "Nickname reports", value: current.openNicknameReports, to: "/admin/reports" },
      ] satisfies Count[],
    },
  ];
});

onMounted(load);
</script>

<template>
  <div v-if="!refused">
    <UAlert
      v-if="problem"
      color="error"
      variant="subtle"
      :title="problem"
      :actions="[{ label: 'Try again', color: 'neutral', variant: 'outline', onClick: load }]"
    />
    <LoadingSkeleton
      v-else-if="!stats"
      label="Loading the counts"
    >
      <SkeletonTiles
        :count="4"
        class="grid-cols-2 sm:grid-cols-4"
      />
    </LoadingSkeleton>
    <div
      v-else
      class="space-y-4"
      data-testid="admin-stats"
    >
      <section
        v-for="group in groups"
        :key="group.title"
        :aria-label="group.title"
      >
        <h2 class="text-2xs font-medium uppercase tracking-label text-muted">
          {{ group.title }}
        </h2>
        <ul class="mt-2 grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-7">
          <li
            v-for="count in group.counts"
            :key="count.label"
            class="border border-default bg-default p-4"
            :data-testid="`stat-${count.label}`"
          >
            <p class="text-xs text-muted">
              {{ count.label }}
            </p>
            <NuxtLink
              v-if="count.to"
              :to="count.to"
              class="mt-1 block text-2xl font-semibold tabular-nums underline"
              :aria-label="`${count.label}: ${count.value}`"
            >
              {{ count.value }}
            </NuxtLink>
            <p
              v-else
              class="mt-1 text-2xl font-semibold tabular-nums"
            >
              {{ count.value }}
            </p>
          </li>
        </ul>
      </section>
    </div>
  </div>
</template>
