<script setup lang="ts">
import { ADMIN_SEARCH_MAX } from "#shared/contracts/admin";
import type { AdminUserListInput, AdminUserListView } from "#shared/contracts/admin";
import AdminPager from "./AdminPager.vue";
import { ADMIN_ONLY, adminErrorMessage } from "~/features/admin/utils/messages";
import { queryPage, queryText } from "~/features/admin/utils/query";
import { userBadges } from "~/features/admin/utils/account-badges";
import { formatDay } from "~/utils/day";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// Accounts, newest first, 25 a page (M28): the list of the Accounts page and of the Authors page's first tab. The search
// and the page are in the address, so Back works. The server decides who is an admin: anyone else gets 403 and sees only
// the message.

const props = defineProps<{
  /** accounts: every account. authors: everyone who was made one, revoked ones too. */
  kind: "accounts" | "authors";
  filter?: AdminUserListInput["filter"];
}>();
/** An admin's answer came: the page may show the form to make an author. */
const emit = defineEmits<{ loaded: [] }>();

const rpc = useRpc();
const route = useRoute();
const router = useRouter();

const TEXTS = {
  accounts: {
    path: "/admin/users",
    search: "Search accounts",
    one: "account",
    many: "accounts",
    none: "No accounts yet.",
    noMatch: "No account matches.",
    columns: ["Email", "Nickname", "Public name", "Roles", "Joined", "Courses"],
  },
  authors: {
    path: "/admin/authors",
    search: "Search authors",
    one: "author",
    many: "authors",
    none: "No authors yet.",
    noMatch: "No author matches.",
    columns: ["Public name", "Email", "Status", "Courses", "Joined"],
  },
};
const texts = TEXTS[props.kind];
// The authors share their row with the form to make one, so their cells are tighter.
const cell = props.kind === "authors" ? "px-3 py-3" : "px-4 py-3";

const page = computed(() => queryPage(route.query.page));
const search = computed(() => queryText(route.query.q).slice(0, ADMIN_SEARCH_MAX).trim());

const text = ref(search.value);
// Back and Forward change the address: the box follows. Its own typing already matches.
watch(search, (value) => {
  if (value !== text.value.trim()) text.value = value;
});

/** A new search starts at the first page, and replaces the history entry. */
function setSearch(value: string) {
  const q = value.trim() || undefined;
  if ((q ?? "") !== search.value) void router.replace({ query: { ...route.query, q, page: undefined } });
}

const data = ref<AdminUserListView | null>(null);
const blocked = ref(false);
const problem = ref<string | null>(null);
const loading = ref(true);
const input = computed<AdminUserListInput>(() => ({ page: page.value, search: search.value, filter: props.filter }));

/** Only the newest page asked for may show. */
let asked = 0;

async function load() {
  const request = ++asked;
  loading.value = true;
  problem.value = null;
  try {
    const answer = await rpc.admin.user.list(input.value);
    if (request !== asked) return;
    data.value = answer;
    emit("loaded");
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

// Leaving the page (or the tab) changes the address too: only this list's own address reads again.
watch(() => [page.value, search.value, props.filter].join("\n"), () => {
  if (route.path !== texts.path || (props.kind === "authors" && route.query.view === "requests")) return;
  void load();
});
onMounted(load);
defineExpose({ load });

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
        :aria-label="texts.search"
        :maxlength="ADMIN_SEARCH_MAX"
        @search="setSearch"
        @clear="setSearch('')"
      />
      <slot name="filters" />
      <p
        v-if="data"
        class="ml-auto text-xs text-muted tabular-nums"
        data-testid="user-total"
      >
        {{ data.total }} {{ data.total === 1 ? texts.one : texts.many }}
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
      :label="`Loading ${texts.many}`"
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
      {{ search || (kind === "accounts" && filter) ? texts.noMatch : data.page > 1 ? "Nothing on this page." : texts.none }}
    </p>
    <div
      v-else-if="data"
      class="overflow-x-auto border border-default bg-default"
    >
      <table
        class="w-full text-left text-sm"
        :aria-label="kind === 'accounts' ? 'Accounts' : 'Authors'"
        data-testid="user-table"
      >
        <thead class="border-b border-default bg-muted text-2xs font-medium uppercase tracking-label text-muted">
          <tr>
            <th
              v-for="column in texts.columns"
              :key="column"
              scope="col"
              class="font-medium"
              :class="[cell, column === 'Courses' ? 'text-right' : '']"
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
              class="font-medium"
              :class="[cell, kind === 'accounts' ? 'whitespace-nowrap' : 'break-words']"
            >
              <NuxtLink
                :to="`/admin/users/${user.id}`"
                class="hover:underline"
                @click.stop
              >
                {{ kind === "accounts" ? user.email : (user.publicName ?? user.email) }}
              </NuxtLink>
            </th>
            <td
              v-if="kind === 'authors'"
              :class="[cell, 'whitespace-nowrap']"
            >
              {{ user.email }}
            </td>
            <template v-else>
              <td :class="cell">
                {{ user.nickname ?? "—" }}
              </td>
              <td :class="cell">
                {{ user.publicName ?? "—" }}
              </td>
            </template>
            <td :class="cell">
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
            <td
              v-if="kind === 'authors'"
              :class="[cell, 'text-right tabular-nums']"
            >
              {{ user.courseCount }}
            </td>
            <td :class="[cell, 'whitespace-nowrap tabular-nums']">
              {{ formatDay(user.createdAt) }}
            </td>
            <td
              v-if="kind === 'accounts'"
              :class="[cell, 'text-right tabular-nums']"
            >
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
