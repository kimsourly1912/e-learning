<script setup lang="ts">
import CourseReports from "./CourseReports.vue";
import { useAdminOverview } from "~/features/admin/composables/useAdminOverview";
import { ReportQueue } from "~/features/reports";

// What learners reported, in two tabs that say how many reports wait in each (the counts of the admin menu). The tab is in
// the address (?tab=nicknames), and only the open one is mounted. A decision reads the counts again.

const route = useRoute();
const router = useRouter();
const { stats, load } = useAdminOverview();

const tab = computed(() => (route.query.tab === "nicknames" ? "nicknames" : "courses"));
const tabs = computed(() => [
  { label: "Courses", value: "courses", badge: stats.value?.openCourseReports || undefined },
  { label: "Nicknames", value: "nicknames", badge: stats.value?.openNicknameReports || undefined },
]);

/** The filter and the page are the course list's, so another tab starts without them. */
function setTab(value: string) {
  if (value !== tab.value) void router.push({ query: { tab: value === "nicknames" ? "nicknames" : undefined } });
}
</script>

<template>
  <div>
    <PageTabs
      :model-value="tab"
      :items="tabs"
      @update:model-value="setTab"
    />
    <CourseReports
      v-if="tab === 'courses'"
      class="mt-4"
      @decided="load"
    />
    <section
      v-else
      class="mt-4"
      aria-label="Nickname reports"
    >
      <p class="mb-3 text-sm text-muted">
        Oldest first. One decision closes every open report of that nickname. A reset gives the learner a new starting
        nickname, and they may choose another one at once.
      </p>
      <ReportQueue @decided="load" />
    </section>
  </div>
</template>
