<script setup lang="ts">
import { ADMIN_PAGE_GROUPS, isAdminPageCurrent } from "~/utils/admin-pages";
import { useAdminOverview } from "~/features/admin";

// The white bar under the header on every admin page below lg, like AuthorSubBar; from lg, AdminMenu takes its place
// (decision 0084). Links only: the server decides who is an admin.

const route = useRoute();
const { waiting } = useAdminOverview();

const tabs = computed(() =>
  ADMIN_PAGE_GROUPS.flat().map((page) => ({
    ...page,
    active: isAdminPageCurrent({ page, path: route.path }),
    count: page.waits ? waiting.value[page.waits] : 0,
  })),
);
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
            :aria-label="tab.count ? `${tab.label}, ${tab.count} waiting` : undefined"
            :data-testid="`admin-tab-${tab.id}`"
          >
            {{ tab.label }}
            <UBadge
              v-if="tab.count"
              class="ms-1 tabular-nums"
              color="warning"
              variant="subtle"
              size="sm"
              :label="String(tab.count)"
            />
          </NuxtLink>
        </nav>
      </TabScroller>
    </UContainer>
  </div>
</template>
