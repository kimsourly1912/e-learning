<script setup lang="ts">
import { AUDIT_TARGET_TYPES } from "#shared/audit";
import { ADMIN_AUDIT_PER_PAGE, AUDIT_FILTER_ACTIONS } from "#shared/contracts/admin";
import type { AdminAuditListInput, AdminAuditListView } from "#shared/contracts/admin";
import AdminPager from "./AdminPager.vue";
import AuditActivityEntry from "./AuditActivityEntry.vue";
import DateRangeFilter from "./DateRangeFilter.vue";
import ListEmpty from "./ListEmpty.vue";
import ResetFilters from "./ResetFilters.vue";
import { auditDays } from "~/features/admin/utils/audit-feed";
import { AUDIT_TARGET_LABELS, auditActionGroups } from "~/features/admin/utils/audit-labels";
import { ADMIN_ONLY, adminErrorMessage } from "~/features/admin/utils/messages";
import { queryDate, queryPage, queryText } from "~/features/admin/utils/query";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// Who did what, newest first (M28, decision 0078). Read only. Every filter and the page are in the address,
// so Back works. The dates are whole Cambodia days, and times show in Cambodia time.

const rpc = useRpc();
const route = useRoute();
const router = useRouter();

/** A group's title has no value. */
interface ActionItem {
  label: string;
  value?: string;
  type?: "label";
}
const ACTIONS: ActionItem[][] = [
  [{ label: "Any action", value: "all" }],
  ...auditActionGroups(AUDIT_FILTER_ACTIONS).map(({ label, items }) => [{ label, type: "label" as const }, ...items]),
];
const TARGETS = [{ label: "About anything", value: "all" }, ...AUDIT_TARGET_TYPES.map((value) => ({ label: AUDIT_TARGET_LABELS[value], value }))];

const page = computed(() => queryPage(route.query.page));
const action = computed(() => AUDIT_FILTER_ACTIONS.find((value) => value === route.query.action));
const targetType = computed(() => AUDIT_TARGET_TYPES.find((value) => value === route.query.targetType));
const from = computed(() => queryDate(route.query.from));
const to = computed(() => queryDate(route.query.to));
const actorId = computed(() => queryText(route.query.actorId).slice(0, 64) || undefined);
const targetId = computed(() => queryText(route.query.targetId).trim().slice(0, 64) || undefined);
const filtered = computed(() => [action.value, targetType.value, from.value, to.value, actorId.value, targetId.value].some(Boolean));
const badRange = computed(() => !!from.value && !!to.value && from.value > to.value);

type FilterName = "action" | "targetType" | "actorId" | "targetId";
interface FilterChange {
  name: FilterName;
  value: unknown;
}
/** A new filter starts at the first page. */
function setFilter(options: FilterChange) {
  const { name, value } = options;
  const next = value === "all" || !value ? undefined : String(value);
  void router.push({ query: { ...route.query, [name]: next, page: undefined } });
}

/** Both days in one step, so Back undoes the whole range. */
function setDates(range: { from?: string; to?: string }) {
  void router.push({ query: { ...route.query, from: range.from, to: range.to, page: undefined } });
}

const data = ref<AdminAuditListView | null>(null);

const days = computed(() => auditDays({ events: data.value?.events ?? [], now: Date.now() }));
const resultSummary = computed(() => {
  const result = data.value;
  if (!result) return "";
  const { events, total, page } = result;
  const label = `${total} ${total === 1 ? "event" : "events"}`;
  if (events.length === 0 || events.length === total) return label;
  const start = (page - 1) * ADMIN_AUDIT_PER_PAGE + 1;
  const end = start + events.length - 1;
  return `Showing ${start}–${end} of ${label}`;
});
const blocked = ref(false);
const problem = ref<string | null>(null);
const loading = ref(true);
const input = computed<AdminAuditListInput>(() => ({
  page: page.value,
  action: action.value,
  targetType: targetType.value,
  from: from.value,
  to: to.value,
  actorId: actorId.value,
  targetId: targetId.value,
}));

let asked = 0;

async function load() {
  const request = ++asked;
  problem.value = null;
  if (badRange.value) {
    data.value = null;
    loading.value = false;
    problem.value = "The first day is after the last day.";
    return;
  }
  loading.value = true;
  try {
    const answer = await rpc.admin.audit.list(input.value);
    if (request === asked) data.value = answer;
  } catch (error) {
    if (request !== asked) return;
    const code = rpcErrorCode(error);
    data.value = null;
    if (code === "UNAUTHENTICATED") await navigateTo({ path: "/sign-in", query: { returnTo: route.fullPath } });
    else if (code === "FORBIDDEN") blocked.value = true;
    else problem.value = adminErrorMessage(code);
  } finally {
    if (request === asked) loading.value = false;
  }
}

watch(() => JSON.stringify(input.value), () => {
  if (route.path === "/admin/audit") void load();
});
onMounted(load);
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
    <div
      class="mb-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center"
      role="group"
      aria-label="Audit log filters"
    >
      <USelectMenu
        :model-value="action ?? 'all'"
        :items="ACTIONS"
        value-key="value"
        :search-input="{ placeholder: 'Search actions' }"
        aria-label="Filter by action"
        class="col-span-2 sm:w-60"
        @update:model-value="(value: unknown) => setFilter({ name: 'action', value })"
      />
      <USelect
        :model-value="targetType ?? 'all'"
        :items="TARGETS"
        aria-label="Filter by what it was about"
        class="col-span-2 sm:w-44"
        @update:model-value="(value: unknown) => setFilter({ name: 'targetType', value })"
      />
      <div class="col-span-2 sm:w-60">
        <DateRangeFilter
          :from="from"
          :to="to"
          @change="setDates"
        />
      </div>
      <div
        v-if="filtered"
        class="col-span-2 flex flex-wrap items-center gap-2"
      >
        <UButton
          v-if="actorId"
          size="xs"
          color="neutral"
          variant="outline"
          trailing-icon="i-lucide-x"
          label="By one account"
          aria-label="Show every account's activity"
          data-testid="audit-actor-filter"
          @click="setFilter({ name: 'actorId', value: undefined })"
        />
        <UButton
          v-if="targetId"
          size="xs"
          color="neutral"
          variant="outline"
          trailing-icon="i-lucide-x"
          label="About one item"
          aria-label="Show activity about everything"
          data-testid="audit-target-filter"
          @click="setFilter({ name: 'targetId', value: undefined })"
        />
        <ResetFilters data-testid="reset-filters" />
      </div>
    </div>
    <div
      v-if="data"
      class="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-muted"
    >
      <p
        class="tabular-nums"
        aria-live="polite"
        data-testid="audit-total"
      >
        {{ resultSummary }}
      </p>
      <p v-if="data.events.length">
        Times in Cambodia
      </p>
    </div>
    <UAlert
      v-if="problem"
      class="mb-3"
      color="error"
      variant="subtle"
      :title="problem"
      :actions="badRange ? [] : [{ label: 'Try again', color: 'neutral', variant: 'outline', onClick: load }]"
    />
    <LoadingSkeleton
      v-if="loading && !data"
      label="Loading the audit log"
    >
      <SkeletonRows :rows="6" />
    </LoadingSkeleton>
    <ListEmpty
      v-else-if="data && data.events.length === 0"
      testid="audit-empty"
      scene="activity"
      :page="data.page"
      :filtered="filtered"
    >
      {{ filtered ? "Nothing matches." : "Nothing has happened yet." }}
    </ListEmpty>
    <section
      v-else-if="data"
      aria-label="Audit events"
      class="space-y-4 transition-opacity motion-reduce:transition-none"
      :class="loading ? 'opacity-60' : ''"
      :aria-busy="loading"
      data-testid="audit-feed"
    >
      <div
        v-for="{ date, name, entries } in days"
        :key="date"
        class="border border-default bg-default"
      >
        <h2 class="border-b border-default bg-muted px-4 py-2 text-sm font-semibold tabular-nums">
          <template v-if="name">
            {{ name }} <span class="font-normal text-muted">{{ date }}</span>
          </template>
          <template v-else>
            {{ date }}
          </template>
        </h2>
        <ol
          class="divide-y divide-default"
          :aria-label="date"
        >
          <AuditActivityEntry
            v-for="entry in entries"
            :key="entry.events[0].id"
            :entry="entry"
          />
        </ol>
      </div>
    </section>
    <AdminPager
      v-if="data"
      :page="data.page"
      :page-count="data.pageCount"
    />
  </div>
</template>
