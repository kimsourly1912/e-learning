<script setup lang="ts">
// The white bar under the header on every author page (docs/design/new-look.md, section 2): four tabs, no label
// (removed Dec 15, 2026). Links only: the server decides who is an author.

const route = useRoute();

// "Courses" also covers the course editor pages under /author/courses.
const tabs = computed(() => [
  { label: "Courses", to: "/author", testId: "author-tab-courses", active: route.path === "/author" || route.path.startsWith("/author/courses") },
  { label: "Nickname reports", to: "/author/reports", testId: "author-tab-reports", active: route.path === "/author/reports" },
  { label: "Stats", to: "/author/stats", testId: "author-tab-stats", active: route.path === "/author/stats" },
  { label: "API keys", to: "/author/api-keys", testId: "author-tab-api-keys", active: route.path === "/author/api-keys" },
]);
</script>

<template>
  <div class="border-b border-default bg-default">
    <!-- On a narrow screen the tabs stay on one line and scroll sideways. -->
    <UContainer>
      <nav
        class="-mb-px flex min-w-0 gap-6 overflow-x-auto"
        aria-label="Author"
      >
        <NuxtLink
          v-for="tab in tabs"
          :key="tab.to"
          :to="tab.to"
          class="shrink-0 whitespace-nowrap border-b-2 py-3 text-sm font-medium"
          :class="tab.active ? 'border-inverted text-highlighted' : 'border-transparent text-muted hover:text-highlighted'"
          :aria-current="tab.active ? 'page' : undefined"
          :data-testid="tab.testId"
        >
          {{ tab.label }}
        </NuxtLink>
      </nav>
    </UContainer>
  </div>
</template>
