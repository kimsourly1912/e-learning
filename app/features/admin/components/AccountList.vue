<script setup lang="ts">
import { ADMIN_SEARCH_MAX } from "#shared/contracts/admin";
import type { AdminUserItem, AdminUserListInput, AdminUserListView } from "#shared/contracts/admin";
import AdminPager from "./AdminPager.vue";
import ListEmpty from "./ListEmpty.vue";
import ResetFilters from "./ResetFilters.vue";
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
const emit = defineEmits<{
  /** An admin's answer came: the page may show the form to make an author. */
  loaded: [];
  /** The server says this isn't an admin: the page hides what is around the list. */
  refused: [];
}>();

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
  },
  authors: {
    path: "/admin/authors",
    search: "Search authors",
    one: "author",
    many: "authors",
    none: "No authors yet. Make someone an author, or approve a request.",
  },
};
const texts = TEXTS[props.kind];
const FILTER_WORDS = { admin: "admin", author: "author", suspended: "suspended account" };

function accountNames(user: AdminUserItem) {
  return [user.publicName, user.nickname].filter(Boolean).join(" · ") || "No nickname yet";
}

const page = computed(() => queryPage(route.query.page));
const search = computed(() => queryText(route.query.q).slice(0, ADMIN_SEARCH_MAX).trim());

const filtered = computed(() => !!search.value || (props.kind === "accounts" && !!props.filter));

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
const entries = computed(() =>
  (data.value?.users ?? []).map((user) => ({
    user,
    badges: userBadges(user).sort((first, second) =>
      Number(second.label === "Suspended") - Number(first.label === "Suspended"),
    ),
  })),
);
const blocked = ref(false);
const problem = ref<string | null>(null);
const loading = ref(true);
const input = computed<AdminUserListInput>(() => ({ page: page.value, search: search.value, filter: props.filter }));

/** Says what was looked for: "No suspended account matches “dara”." */
const noMatch = computed(() => {
  const what = props.filter ? FILTER_WORDS[props.filter] : texts.one;
  return search.value ? `No ${what} matches “${search.value}”.` : `No ${what} now.`;
});

/** The question the rows on screen answer. */
let shown = "";

/** Only the newest page asked for may show. */
let asked = 0;

async function load() {
  const request = ++asked;
  const question = JSON.stringify(input.value);
  loading.value = true;
  problem.value = null;
  try {
    const answer = await rpc.admin.user.list(input.value);
    if (request !== asked) return;
    data.value = answer;
    shown = question;
    emit("loaded");
  } catch (error) {
    if (request !== asked) return;
    const code = rpcErrorCode(error);
    if (code === "UNAUTHENTICATED") await navigateTo({ path: "/sign-in", query: { returnTo: route.fullPath } });
    else if (code === "FORBIDDEN") {
      blocked.value = true;
      emit("refused");
    } else {
      problem.value = adminErrorMessage(code);
      // Rows of another search or filter must not stand under this one.
      if (shown !== question) data.value = null;
    }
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
      <ResetFilters
        v-if="filtered"
        data-testid="reset-filters"
      />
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
      <SkeletonTiles
        v-if="kind === 'authors'"
        :count="3"
        class="sm:grid-cols-2 lg:grid-cols-3"
      />
      <SkeletonRows
        v-else
        :rows="5"
        badge
      />
    </LoadingSkeleton>
    <ListEmpty
      v-else-if="data && data.users.length === 0"
      testid="user-empty"
      :scene="kind"
      :page="data.page"
      :filtered="filtered"
    >
      {{ filtered ? noMatch : texts.none }}
    </ListEmpty>
    <!-- The old rows stay, dimmed, while the next ones are on their way. -->
    <ul
      v-else-if="data && kind === 'accounts'"
      class="divide-y divide-default border border-default bg-default transition-opacity motion-reduce:transition-none"
      :class="loading ? 'opacity-60' : ''"
      :aria-busy="loading"
      aria-label="Accounts"
      data-testid="user-directory"
    >
      <li
        v-for="{ user, badges } in entries"
        :key="user.id"
        data-testid="user-row"
      >
        <NuxtLink
          :to="`/admin/users/${user.id}`"
          class="group grid min-h-12 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 px-3 py-2 hover:bg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:px-4 sm:py-1.5"
        >
          <span class="col-start-1 row-start-1 min-w-0">
            <span class="block font-medium wrap-anywhere text-highlighted">{{ user.email }}</span>
            <span class="block text-xs wrap-anywhere text-muted">{{ accountNames(user) }}</span>
          </span>
          <span class="col-start-1 row-start-2 flex flex-wrap items-center gap-1 sm:col-start-2 sm:row-start-1 sm:justify-end">
            <UBadge
              v-for="badge in badges"
              :key="badge.label"
              :color="badge.color"
              :label="badge.label"
              variant="subtle"
            />
            <span
              v-if="badges.length === 0"
              class="text-xs text-muted"
            >Learner</span>
          </span>
          <UIcon
            name="i-lucide-chevron-right"
            class="col-start-2 row-span-2 row-start-1 size-4 text-muted group-hover:text-highlighted sm:col-start-3 sm:row-span-1"
            aria-hidden="true"
          />
        </NuxtLink>
      </li>
    </ul>
    <ul
      v-else-if="data"
      class="grid gap-3 transition-opacity motion-reduce:transition-none sm:grid-cols-2 lg:grid-cols-3"
      :class="loading ? 'opacity-60' : ''"
      :aria-busy="loading"
      aria-label="Authors"
      data-testid="author-directory"
    >
      <li
        v-for="{ user, badges } in entries"
        :key="user.id"
        class="min-w-0"
        data-testid="user-row"
      >
        <NuxtLink
          :to="`/admin/users/${user.id}`"
          class="group flex h-full flex-col border border-default bg-default hover:border-accented focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary"
        >
          <div class="flex flex-1 flex-col gap-3 p-4">
            <div class="flex items-start gap-3">
              <UAvatar
                :alt="user.publicName ?? user.email"
                size="xl"
                class="border border-default bg-muted"
                :ui="{ fallback: 'text-accent' }"
                aria-hidden="true"
              />
              <div class="min-w-0 flex-1">
                <p class="font-semibold wrap-anywhere text-highlighted">
                  {{ user.publicName ?? user.email }}
                </p>
                <p
                  v-if="user.publicName"
                  class="mt-0.5 text-xs wrap-anywhere text-muted"
                >
                  {{ user.email }}
                </p>
              </div>
              <UIcon
                name="i-lucide-arrow-right"
                class="mt-0.5 size-4 shrink-0 text-muted group-hover:text-highlighted"
                aria-hidden="true"
              />
            </div>
            <div class="flex flex-wrap items-center gap-1">
              <UBadge
                v-for="badge in badges"
                :key="badge.label"
                :color="badge.color"
                :label="badge.label"
                variant="subtle"
              />
              <span v-if="badges.length === 0" class="text-xs text-muted">Learner</span>
            </div>
          </div>
          <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-t border-default bg-muted px-4 py-2.5 text-xs tabular-nums">
            <span class="inline-flex items-center gap-1.5 font-medium">
              <UIcon name="i-lucide-book-open" class="size-4 text-muted" aria-hidden="true" />
              {{ user.courseCount }} {{ user.courseCount === 1 ? "course" : "courses" }}
            </span>
            <span class="text-muted">Joined {{ formatDay(user.createdAt) }}</span>
          </div>
        </NuxtLink>
      </li>
    </ul>
    <AdminPager
      v-if="data"
      :page="data.page"
      :page-count="data.pageCount"
    />
  </div>
</template>
