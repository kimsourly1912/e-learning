<script setup lang="ts">
import { ADMIN_USER_FILTERS } from "#shared/contracts/admin";
import AccountList from "./AccountList.vue";

// Every account (M28). The filter is in the address, with the search and the page of the list.

const route = useRoute();
const router = useRouter();

type Filter = (typeof ADMIN_USER_FILTERS)[number];
const FILTERS = [
  { label: "All accounts", value: "all" },
  { label: "Admins", value: "admin" },
  { label: "Authors (revoked too)", value: "author" },
  { label: "Suspended", value: "suspended" },
];

const filter = computed<Filter | undefined>(() => ADMIN_USER_FILTERS.find((value) => value === route.query.filter));

/** A choice starts at the first page and adds a history entry. */
function setFilter(value: unknown) {
  const next = value === "all" ? undefined : String(value);
  void router.push({ query: { ...route.query, filter: next, page: undefined } });
}
</script>

<template>
  <AccountList
    kind="accounts"
    :filter="filter"
  >
    <template #filters>
      <USelect
        :model-value="filter ?? 'all'"
        :items="FILTERS"
        aria-label="Filter accounts"
        class="w-full sm:w-56"
        @update:model-value="setFilter"
      />
    </template>
  </AccountList>
</template>
