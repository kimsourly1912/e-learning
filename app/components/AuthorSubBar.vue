<script setup lang="ts">
// The white bar under the header on every author page (docs/design/new-look.md, section 2): an "Author" label and
// three tabs. Links only: the server decides who is an author.

const route = useRoute();

// "Courses" also covers the course editor pages under /author/courses.
const tabs = computed(() => [
  { label: "Courses", to: "/author", testId: "author-tab-courses", active: route.path === "/author" || route.path.startsWith("/author/courses") },
  { label: "Nickname reports", to: "/author/reports", testId: "author-tab-reports", active: route.path === "/author/reports" },
  { label: "Stats", to: "/author/stats", testId: "author-tab-stats", active: route.path === "/author/stats" },
]);
</script>

<template>
  <div class="border-b border-default bg-default">
    <UContainer class="flex items-center gap-6">
      <span class="text-[11px] font-medium uppercase tracking-[.08em] text-muted">Author</span>
      <nav
        class="flex gap-5"
        aria-label="Author"
      >
        <NuxtLink
          v-for="tab in tabs"
          :key="tab.to"
          :to="tab.to"
          class="-mb-px border-b-2 py-3 text-sm font-medium"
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
