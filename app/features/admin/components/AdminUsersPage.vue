<script setup lang="ts">
import { ADMIN_SEARCH_MAX, ADMIN_USER_FILTERS } from "#shared/contracts/admin";
import type { AdminUserListInput, AdminUserListView } from "#shared/contracts/admin";
import AdminPager from "./AdminPager.vue";
import { ADMIN_ONLY, adminErrorMessage } from "~/features/admin/utils/messages";
import { queryPage, queryText } from "~/features/admin/utils/query";
import { userBadges } from "~/features/admin/utils/account-badges";
import { formatDay } from "~/utils/day";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// Every account, newest first, 25 a page (M28). The search, the filter and the page are in the address, so Back works.
// The server decides who is an admin: anyone else gets 403 and sees only the message.

const rpc = useRpc();
const route = useRoute();
const router = useRouter();

type Filter = (typeof ADMIN_USER_FILTERS)[number];
const FILTERS = [
  { label: "All accounts", value: "all" },
  { label: "Admins", value: "admin" },
  { label: "Authors (revoked too)", value: "author" },
  { label: "Suspended", value: "suspended" },
];

const page = computed(() => queryPage(route.query.page));
const search = computed(() => queryText(route.query.q).slice(0, ADMIN_SEARCH_MAX).trim());
const filter = computed<Filter | undefined>(() => ADMIN_USER_FILTERS.find((value) => value === route.query.filter));

const text = ref(search.value);
// Back and Forward change the address: the box follows. Its own typing already matches.
watch(search, (value) => {
  if (value !== text.value.trim()) text.value = value;
});

/** A new search or filter starts at the first page. Typing replaces the history entry, a choice adds one. */
function setSearch(value: string) {
  const q = value.trim() || undefined;
  if ((q ?? "") !== search.value) void router.replace({ query: { ...route.query, q, page: undefined } });
}
function setFilter(value: unknown) {
  const next = value === "all" ? undefined : String(value);
  void router.push({ query: { ...route.query, filter: next, page: undefined } });
}

const data = ref<AdminUserListView | null>(null);
const blocked = ref(false);
const problem = ref<string | null>(null);
const loading = ref(true);
const input = computed<AdminUserListInput>(() => ({ page: page.value, search: search.value, filter: filter.value }));

/** Only the newest page asked for may show. */
let asked = 0;

async function load() {
  const request = ++asked;
  loading.value = true;
  problem.value = null;
  try {
    const answer = await rpc.admin.user.list(input.value);
    if (request === asked) data.value = answer;
  } catch (error) {
    if (request !== asked) return;
    const code = rpcErrorCode(error);
    if (code === "UNAUTHENTICATED") await navigateTo({ path: "/sign-in", query: { returnTo: route.fullPath } });
    else if (code === "FORBIDDEN") blocked.value = true;
    else problem.value = adminErrorMessage(code);
  } finally {
    if (request === asked) loading.value = false;
  }
}

// Leaving the page changes the address too: only this list's own address reads again.
watch(() => [page.value, search.value, filter.value].join("\n"), () => {
  if (route.path === "/admin/users") void load();
});
onMounted(load);

const open = (userId: string) => navigateTo(`/admin/users/${userId}`);
</script>

<template>
  <UAlert
    v-if="blocked"
    color="warning"
    variant="subtle"
    :title="ADMIN_ONLY"
    data-testid="admin-only"
  />
  <div
    v-else
    class="min-w-0"
  >
    <div class="mb-3 flex flex-wrap items-center gap-2">
      <SearchInput
        v-model="text"
        class="w-full sm:w-80"
        placeholder="Email, nickname or public name"
        aria-label="Search accounts"
        :maxlength="ADMIN_SEARCH_MAX"
        @search="setSearch"
        @clear="setSearch('')"
      />
      <USelect
        :model-value="filter ?? 'all'"
        :items="FILTERS"
        aria-label="Filter accounts"
        class="w-full sm:w-56"
        @update:model-value="setFilter"
      />
      <p
        v-if="data"
        class="ml-auto text-xs text-muted tabular-nums"
        data-testid="user-total"
      >
        {{ data.total }} {{ data.total === 1 ? "account" : "accounts" }}
      </p>
    </div>
    <UAlert
      v-if="problem"
      class="mb-3"
      color="error"
      variant="subtle"
      :title="problem"
      :actions="[{ label: 'Try again', color: 'neutral', variant: 'outline', onClick: load }]"
    />
    <LoadingSkeleton
      v-if="loading && !data"
      label="Loading accounts"
    >
      <SkeletonRows
        :rows="5"
        badge
      />
    </LoadingSkeleton>
    <p
      v-else-if="data && data.users.length === 0"
      class="border border-dashed border-default bg-default px-6 py-10 text-center text-muted"
      data-testid="user-empty"
    >
      {{ search || filter ? "No account matches." : data.page > 1 ? "Nothing on this page." : "No accounts yet." }}
    </p>
    <div
      v-else-if="data"
      class="overflow-x-auto border border-default bg-default"
    >
      <table
        class="w-full text-left text-sm"
        aria-label="Accounts"
        data-testid="user-table"
      >
        <thead class="border-b border-default bg-muted text-2xs font-medium uppercase tracking-label text-muted">
          <tr>
            <th
              v-for="column in ['Email', 'Nickname', 'Public name', 'Roles', 'Joined', 'Courses']"
              :key="column"
              scope="col"
              class="px-4 py-3 font-medium"
              :class="column === 'Courses' ? 'text-right' : ''"
            >
              {{ column }}
            </th>
          </tr>
        </thead>
        <tbody class="divide-y divide-default">
          <!-- The whole row opens the account; the link is for the keyboard. -->
          <tr
            v-for="user in data.users"
            :key="user.id"
            class="cursor-pointer hover:bg-muted"
            data-testid="user-row"
            @click="open(user.id)"
          >
            <th
              scope="row"
              class="px-4 py-3 font-medium break-all"
            >
              <NuxtLink
                :to="`/admin/users/${user.id}`"
                class="hover:underline"
                @click.stop
              >
                {{ user.email }}
              </NuxtLink>
            </th>
            <td class="px-4 py-3">
              {{ user.nickname ?? "—" }}
            </td>
            <td class="px-4 py-3">
              {{ user.publicName ?? "—" }}
            </td>
            <td class="px-4 py-3">
              <span class="flex flex-wrap gap-1">
                <UBadge
                  v-for="badge in userBadges(user)"
                  :key="badge.label"
                  :color="badge.color"
                  :label="badge.label"
                  variant="subtle"
                />
              </span>
            </td>
            <td class="px-4 py-3 whitespace-nowrap tabular-nums">
              {{ formatDay(user.createdAt) }}
            </td>
            <td class="px-4 py-3 text-right tabular-nums">
              {{ user.courseCount }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <AdminPager
      v-if="data"
      :page="data.page"
      :page-count="data.pageCount"
    />
  </div>
</template>
