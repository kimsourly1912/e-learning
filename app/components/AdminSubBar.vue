<script setup lang="ts">
import { ADMIN_PAGE_GROUPS, isAdminPageCurrent } from "~/utils/admin-pages";
import { useAdminOverview } from "~/features/admin";

// Under the header on every admin page below lg: a button with the current page's name that opens the whole menu, so no
// page hides off the side of a small screen (decision 0088). From lg, the menu itself shows.

const route = useRoute();
const { waiting } = useAdminOverview();

const open = ref(false);
const current = computed(() => ADMIN_PAGE_GROUPS.flat().find((page) => isAdminPageCurrent({ page, path: route.path })));
const total = computed(() => waiting.value.authors + waiting.value.reports);
const label = computed(() => current.value?.label ?? "Admin pages");
</script>

<template>
  <div class="border-b border-default bg-default">
    <UContainer class="py-2">
      <UPopover
        v-model:open="open"
        :content="{ align: 'start', sideOffset: 4 }"
        :ui="{ content: 'w-(--reka-popper-anchor-width) p-2' }"
      >
        <UButton
          block
          color="neutral"
          variant="outline"
          :icon="current?.icon"
          trailing-icon="i-lucide-chevrons-up-down"
          :aria-label="`Admin pages, now on ${label}${total ? `, ${total} waiting` : ''}`"
          data-testid="admin-pages"
          :ui="{ trailingIcon: 'ms-auto' }"
        >
          {{ label }}
          <UBadge
            v-if="total"
            class="tabular-nums"
            color="warning"
            variant="subtle"
            size="sm"
            :label="`${total} waiting`"
          />
        </UButton>
        <template #content>
          <!-- A click on any link closes it, the current page's too. -->
          <AdminMenu @click="open = false" />
        </template>
      </UPopover>
    </UContainer>
  </div>
</template>
