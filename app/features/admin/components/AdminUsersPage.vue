<script setup lang="ts">
import { ADMIN_USER_FILTERS } from "#shared/contracts/admin";
import AccountList from "./AccountList.vue";
import { useAdminOverview } from "~/features/admin/composables/useAdminOverview";

// Every account (M28). The filter is a row of tabs that say how many accounts each holds (the counts of the Overview). It
// is in the address, with the search and the page of the list.

const route = useRoute();
const router = useRouter();
const { stats } = useAdminOverview();

type Filter = (typeof ADMIN_USER_FILTERS)[number];

const filter = computed<Filter | undefined>(() => ADMIN_USER_FILTERS.find((value) => value === route.query.filter));
const tabs = computed(() => {
  const counts = stats.value?.accounts;
  return [
    { label: "All", value: "all", badge: counts?.total },
    { label: "Admins", value: "admin", badge: counts?.admins },
    // Revoked ones too, as in the list.
    { label: "Authors", value: "author", badge: counts && counts.activeAuthors + counts.revokedAuthors },
    { label: "Suspended", value: "suspended", badge: counts?.suspended },
  ];
});

/** A choice keeps the search, starts at the first page and adds a history entry. */
function setFilter(value: string) {
  if (value !== (filter.value ?? "all")) void router.push({ query: { ...route.query, filter: value === "all" ? undefined : value, page: undefined } });
}

const refused = ref(false);
</script>

<template>
  <div>
    <PageTabs
      v-if="!refused"
      class="mb-4"
      :model-value="filter ?? 'all'"
      :items="tabs"
      @update:model-value="setFilter"
    />
    <AccountList
      kind="accounts"
      :filter="filter"
      @refused="refused = true"
    />
  </div>
</template>
