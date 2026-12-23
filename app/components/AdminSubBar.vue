<script setup lang="ts">
// The white bar under the header on every admin page (M27), like AuthorSubBar. Links only: the server decides who is an
// admin.

const route = useRoute();

// "Applications" also covers one application's page.
const tabs = computed(() => [
  { label: "Applications", to: "/admin", testId: "admin-tab-applications", active: route.path === "/admin" || route.path.startsWith("/admin/applications") },
  { label: "Users", to: "/admin/users", testId: "admin-tab-users", active: route.path === "/admin/users" || route.path.startsWith("/admin/users/") },
  { label: "Courses", to: "/admin/courses", testId: "admin-tab-courses", active: route.path === "/admin/courses" },
  { label: "Reports", to: "/admin/reports", testId: "admin-tab-reports", active: route.path === "/admin/reports" },
  { label: "Categories", to: "/admin/categories", testId: "admin-tab-categories", active: route.path === "/admin/categories" },
  { label: "Certificates", to: "/admin/certificates", testId: "admin-tab-certificates", active: route.path === "/admin/certificates" },
  { label: "Audit log", to: "/admin/audit", testId: "admin-tab-audit", active: route.path === "/admin/audit" },
]);
</script>

<template>
  <div class="border-b border-default bg-default">
    <UContainer>
      <TabScroller
        :active="route.path"
        class="-mb-px"
      >
        <nav
          class="flex gap-6"
          aria-label="Admin"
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
      </TabScroller>
    </UContainer>
  </div>
</template>
