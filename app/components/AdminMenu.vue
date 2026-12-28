<script setup lang="ts">
import { ADMIN_PAGE_GROUPS, isAdminPageCurrent } from "~/utils/admin-pages";
import { useAdminOverview } from "~/features/admin";

// The admin pages' links: a column on the left from lg, and what AdminSubBar opens below it (decisions 0084, 0088). Links only: the server decides who is an
// admin.

const route = useRoute();
const { waiting } = useAdminOverview();

// `active` is set on every item: left to the link, "/admin" could count as current on the pages under it.
const items = computed(() =>
  ADMIN_PAGE_GROUPS.map((group) =>
    group.map((page) => {
      const count = page.waits ? waiting.value[page.waits] : 0;
      return {
        label: page.label,
        icon: page.icon,
        to: page.to,
        active: isAdminPageCurrent({ page, path: route.path }),
        badge: count ? { label: String(count), color: "warning" as const, variant: "subtle" as const } : undefined,
        "aria-label": count ? `${page.label}, ${count} waiting` : undefined,
        "data-testid": `admin-menu-${page.id}`,
      };
    }),
  ),
);
</script>

<template>
  <UNavigationMenu
    orientation="vertical"
    :items="items"
    aria-label="Admin"
  />
</template>
