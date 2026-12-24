<script setup lang="ts">
import { AUDIT_TARGET_TYPES } from "#shared/audit";
import { AUDIT_FILTER_ACTIONS } from "#shared/contracts/admin";
import type { AdminAuditEvent, AdminAuditListInput, AdminAuditListView } from "#shared/contracts/admin";
import AdminPager from "./AdminPager.vue";
import { AUDIT_TARGET_LABELS, auditActionLabel, auditTargetLabel } from "~/features/admin/utils/audit-labels";
import { ADMIN_ONLY, adminErrorMessage } from "~/features/admin/utils/messages";
import { queryDate, queryPage, queryText } from "~/features/admin/utils/query";
import { formatDayTime } from "~/utils/day";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// Who did what, newest first, 50 a page (M28, decision 0078). Read only. Every filter and the page are in the address,
// so Back works. The dates are whole Cambodia days, and times show in Cambodia time.

const rpc = useRpc();
const route = useRoute();
const router = useRouter();

const ACTIONS = [{ label: "Any action", value: "all" }, ...AUDIT_FILTER_ACTIONS.map((value) => ({ label: auditActionLabel(value), value }))];
const TARGETS = [{ label: "Any target", value: "all" }, ...AUDIT_TARGET_TYPES.map((value) => ({ label: AUDIT_TARGET_LABELS[value], value }))];

const page = computed(() => queryPage(route.query.page));
const action = computed(() => AUDIT_FILTER_ACTIONS.find((value) => value === route.query.action));
const targetType = computed(() => AUDIT_TARGET_TYPES.find((value) => value === route.query.targetType));
const from = computed(() => queryDate(route.query.from));
const to = computed(() => queryDate(route.query.to));
const actorId = computed(() => queryText(route.query.actorId).slice(0, 64) || undefined);
const targetId = computed(() => queryText(route.query.targetId).trim().slice(0, 64) || undefined);
const filtered = computed(() => [action.value, targetType.value, from.value, to.value, actorId.value, targetId.value].some(Boolean));
const badRange = computed(() => !!from.value && !!to.value && from.value > to.value);

type FilterName = "action" | "targetType" | "from" | "to" | "actorId" | "targetId";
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

const data = ref<AdminAuditListView | null>(null);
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

/** The admin page of the target, when there is one that can open it. */
function targetPage(event: AdminAuditEvent) {
  if (!event.canOpenTarget) return null;
  if (event.targetType === "user") return `/admin/users/${event.targetId}`;
  if (event.targetType === "course") return { path: "/admin/courses", query: { courseId: event.targetId } };
  return null;
}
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
    <div class="mb-3 flex flex-wrap items-end gap-2">
      <USelect
        :model-value="action ?? 'all'"
        :items="ACTIONS"
        aria-label="Filter by action"
        class="w-full sm:w-64"
        @update:model-value="(value: unknown) => setFilter({ name: 'action', value })"
      />
      <USelect
        :model-value="targetType ?? 'all'"
        :items="TARGETS"
        aria-label="Filter by target type"
        class="w-full sm:w-44"
        @update:model-value="(value: unknown) => setFilter({ name: 'targetType', value })"
      />
      <label class="flex items-center gap-2 text-sm text-muted">
        From
        <UInput
          type="date"
          :model-value="from ?? ''"
          data-testid="audit-from"
          @change="(event: Event) => setFilter({ name: 'from', value: (event.target as HTMLInputElement).value })"
        />
      </label>
      <label class="flex items-center gap-2 text-sm text-muted">
        To
        <UInput
          type="date"
          :model-value="to ?? ''"
          data-testid="audit-to"
          @change="(event: Event) => setFilter({ name: 'to', value: (event.target as HTMLInputElement).value })"
        />
      </label>
      <p
        v-if="data"
        class="ml-auto text-xs text-muted tabular-nums"
        data-testid="audit-total"
      >
        {{ data.total }} {{ data.total === 1 ? "event" : "events" }}
      </p>
    </div>
    <div
      v-if="actorId || targetId"
      class="mb-3 flex flex-wrap items-center gap-2 text-sm"
    >
      <UButton
        v-if="actorId"
        size="xs"
        color="neutral"
        variant="outline"
        trailing-icon="i-lucide-x"
        label="One account's activity"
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
        label="One target's history"
        aria-label="Show every target"
        data-testid="audit-target-filter"
        @click="setFilter({ name: 'targetId', value: undefined })"
      />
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
    <p
      v-else-if="data && data.events.length === 0"
      class="border border-dashed border-default bg-default px-6 py-10 text-center text-muted"
      data-testid="audit-empty"
    >
      {{ filtered ? "Nothing matches." : data.page > 1 ? "Nothing on this page." : "Nothing has happened yet." }}
    </p>
    <div
      v-else-if="data"
      class="overflow-x-auto border border-default bg-default"
    >
      <table
        class="w-full text-left text-sm"
        aria-label="Audit log"
        data-testid="audit-table"
      >
        <thead class="border-b border-default bg-muted text-2xs font-medium uppercase tracking-label text-muted">
          <tr>
            <th
              v-for="column in ['Time (Cambodia)', 'Action', 'By', 'Target']"
              :key="column"
              scope="col"
              class="px-4 py-3 font-medium"
            >
              {{ column }}
            </th>
          </tr>
        </thead>
        <tbody class="divide-y divide-default">
          <tr
            v-for="event in data.events"
            :key="event.id"
            data-testid="audit-row"
          >
            <td class="px-4 py-3 whitespace-nowrap tabular-nums">
              {{ formatDayTime(event.createdAt) }}
            </td>
            <th
              scope="row"
              class="px-4 py-3 font-medium"
            >
              {{ auditActionLabel(event.action) }}
            </th>
            <td class="px-4 py-3">
              <template v-if="event.actor.kind === 'account'">
                <NuxtLink
                  :to="`/admin/users/${event.actor.userId}`"
                  class="whitespace-nowrap hover:underline"
                >
                  {{ event.actor.email }}
                </NuxtLink>
                <p
                  v-if="event.actor.publicName"
                  class="text-xs text-muted break-words"
                >
                  {{ event.actor.publicName }}
                </p>
              </template>
              <template v-else>
                {{ event.actor.kind === "deleted" ? "Deleted account" : "Owner's script" }}
              </template>
            </td>
            <td class="px-4 py-3">
              <p>{{ auditTargetLabel(event.targetType) }}</p>
              <p class="text-xs break-all">
                <NuxtLink
                  v-if="targetPage(event)"
                  :to="targetPage(event)!"
                  class="underline"
                  data-testid="audit-target-link"
                >{{ event.targetId }}</NuxtLink>
                <span
                  v-else
                  class="text-muted"
                >{{ event.targetId }}</span>
              </p>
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
