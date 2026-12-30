<script setup lang="ts">
import type { AdminUserView } from "#shared/contracts/admin";
import AccountCourses from "./AccountCourses.vue";
import ReasonDialog from "./ReasonDialog.vue";
import { ADMIN_ONLY, APPLICATION_BADGES, adminActionErrorMessage } from "~/features/admin/utils/messages";
import { USER_ACTIONS, userActions } from "~/features/admin/utils/account-actions";
import type { UserAction } from "~/features/admin/utils/account-actions";
import { userBadges } from "~/features/admin/utils/account-badges";
import { formatDay } from "~/utils/day";
import { rpcErrorCode, useRpc } from "~/utils/rpc";

// One account (M28): its facts, why it is suspended or revoked, its author requests, the open reports of its nickname,
// and the actions that fit. Each action answers with the account as it is now.

const rpc = useRpc();
const route = useRoute();
const toast = useToast();
const userId = String(route.params.id);

const user = ref<AdminUserView | null>(null);
const blocked = ref(false);
const problem = ref<string | null>(null);
/** No such account: trying again can't help. */
const missing = ref(false);
const pending = ref<UserAction | null>(null);

async function load() {
  problem.value = null;
  try {
    user.value = await rpc.admin.user.get({ userId });
  } catch (error) {
    const code = rpcErrorCode(error);
    if (code === "UNAUTHENTICATED") await navigateTo({ path: "/sign-in", query: { returnTo: route.fullPath } });
    else if (code === "FORBIDDEN") blocked.value = true;
    else {
      missing.value = code === "USER_NOT_FOUND";
      problem.value = adminActionErrorMessage(code);
    }
  }
}

const CALLS = {
  suspend: (reason: string) => rpc.admin.user.suspend({ userId, reason }),
  unsuspend: () => rpc.admin.user.unsuspend({ userId }),
  revoke: (reason: string) => rpc.admin.author.revoke({ userId, reason }),
  restore: () => rpc.admin.author.restore({ userId }),
};

async function act(reason: string) {
  const action = pending.value;
  if (!action) return;
  user.value = await CALLS[action](reason);
  toast.add({ title: USER_ACTIONS[action].done });
}

const facts = computed(() => {
  const current = user.value;
  if (!current) return [];
  return [
    { label: "Nickname", value: current.nickname ?? "Not set" },
    { label: "Public name", value: current.publicName ?? "Not an author" },
    { label: "Joined", value: formatDay(current.createdAt) },
    { label: "Courses, drafts included", value: String(current.courseCount) },
  ];
});

onMounted(load);
</script>

<template>
  <div class="space-y-4">
    <UAlert
      v-if="blocked"
      color="warning"
      variant="subtle"
      :title="ADMIN_ONLY"
      data-testid="admin-only"
    />
    <template v-else>
      <UAlert
        v-if="problem"
        color="warning"
        variant="subtle"
        :title="problem"
        :actions="missing ? [{ label: 'All accounts', color: 'neutral', variant: 'outline', to: '/admin/users' }] : [{ label: 'Try again', color: 'neutral', variant: 'outline', onClick: load }]"
        role="alert"
        data-testid="user-problem"
      />
      <LoadingSkeleton
        v-if="!user && !problem"
        label="Loading the account"
      >
        <SkeletonPanel :fields="3" />
      </LoadingSkeleton>
      <div
        v-if="user"
        class="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]"
      >
        <div class="min-w-0 space-y-4">
          <section class="border border-default bg-default p-5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h2 class="text-base font-semibold break-all">
                {{ user.email }}
              </h2>
              <span
                class="flex flex-wrap gap-1"
                data-testid="user-badges"
              >
                <UBadge
                  v-for="badge in userBadges(user)"
                  :key="badge.label"
                  :color="badge.color"
                  :label="badge.label"
                  variant="subtle"
                />
              </span>
            </div>
            <dl class="mt-4 grid grid-cols-2 gap-3 text-sm">
              <div
                v-for="fact in facts"
                :key="fact.label"
              >
                <dt class="text-2xs font-medium uppercase tracking-label text-muted">
                  {{ fact.label }}
                </dt>
                <dd class="mt-1 break-words tabular-nums">
                  {{ fact.value }}
                </dd>
              </div>
            </dl>
            <div
              v-if="user.suspendedReason"
              class="mt-4 text-sm"
              data-testid="suspended-reason"
            >
              <p class="text-2xs font-medium uppercase tracking-label text-muted">
                Suspended {{ user.suspendedAt === null ? "" : formatDay(user.suspendedAt) }}
              </p>
              <p class="mt-1 whitespace-pre-line break-words">
                {{ user.suspendedReason }}
              </p>
            </div>
            <div
              v-if="user.authorRevokedReason"
              class="mt-4 text-sm"
              data-testid="revoked-reason"
            >
              <p class="text-2xs font-medium uppercase tracking-label text-muted">
                Why the author access was revoked
              </p>
              <p class="mt-1 whitespace-pre-line break-words">
                {{ user.authorRevokedReason }}
              </p>
            </div>
            <div class="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-default pt-4">
            <p
              v-if="user.isAdmin"
              class="text-sm text-muted"
              data-testid="admin-account"
            >
              This is an admin account. Admin accounts can't be suspended or revoked, your own included.
            </p>
            <div
              v-else
              class="flex flex-wrap gap-2"
            >
              <UButton
                v-for="action in userActions(user)"
                :key="action"
                :color="USER_ACTIONS[action].danger ? 'error' : 'neutral'"
                variant="outline"
                :label="USER_ACTIONS[action].label"
                :data-testid="`action-${action}`"
                @click="pending = action"
              />
            </div>
            <NuxtLink
              :to="{ path: '/admin/audit', query: { actorId: user.id } }"
              class="text-sm font-medium underline"
              data-testid="their-activity"
            >Their activity</NuxtLink>
            </div>
          </section>

          <AccountCourses
            v-if="user.courseCount > 0"
            :user-id="user.id"
          />
        </div>
        <div class="min-w-0 space-y-4">
          <section
            class="border border-default bg-default p-5"
            aria-labelledby="applications-heading"
          >
            <h2
              id="applications-heading"
              class="text-base font-semibold"
            >
              Author requests
            </h2>
            <p
              v-if="user.applications.length === 0"
              class="mt-1 flex items-center gap-2 text-sm text-muted"
            >
              <AdminEmptyIllustration scene="requests" compact />
              None.
            </p>
            <ul
              v-else
              class="mt-2 divide-y divide-default"
            >
              <li
                v-for="application in user.applications"
                :key="application.id"
                class="py-3 text-sm"
              >
                <div class="flex flex-wrap items-center gap-2">
                  <NuxtLink
                    :to="`/admin/applications/${application.id}`"
                    class="font-medium hover:underline"
                  >
                    {{ application.publicName }}
                  </NuxtLink>
                  <UBadge
                    :color="APPLICATION_BADGES[application.status].color"
                    :label="APPLICATION_BADGES[application.status].label"
                    variant="subtle"
                  />
                  <span class="text-xs text-muted tabular-nums">Sent {{ formatDay(application.createdAt) }}</span>
                </div>
                <p
                  v-if="application.decisionReason"
                  class="mt-1 whitespace-pre-line break-words text-muted"
                >
                  {{ application.decisionReason }}
                </p>
              </li>
            </ul>
          </section>

          <section
            class="border border-default bg-default p-5"
            aria-labelledby="reports-heading"
          >
            <h2
              id="reports-heading"
              class="text-base font-semibold"
            >
              Open nickname reports
            </h2>
            <p
              v-if="user.openReports.length === 0"
              class="mt-1 flex items-center gap-2 text-sm text-muted"
            >
              <AdminEmptyIllustration scene="reports" compact />
              None.
            </p>
            <template v-else>
              <ul class="mt-2 divide-y divide-default">
                <li
                  v-for="report in user.openReports"
                  :key="report.nickname"
                  class="py-3 text-sm"
                >
                  <p class="font-medium break-words">
                    {{ report.nickname }}
                  </p>
                  <p class="text-xs text-muted tabular-nums">
                    {{ report.reportCount }} {{ report.reportCount === 1 ? "report" : "reports" }}, first {{ formatDay(report.firstReportedAt) }}, last {{ formatDay(report.lastReportedAt) }}
                  </p>
                </li>
              </ul>
              <NuxtLink
                to="/admin/reports?tab=nicknames"
                class="text-sm font-medium underline"
              >
                Review reports
              </NuxtLink>
            </template>
          </section>
        </div>
      </div>
    </template>

    <ReasonDialog
      v-if="user && pending"
      :title="USER_ACTIONS[pending].title(user.email)"
      :description="USER_ACTIONS[pending].description"
      :confirm-label="USER_ACTIONS[pending].label"
      :danger="USER_ACTIONS[pending].danger"
      :reason-help="USER_ACTIONS[pending].reasonHelp"
      :action="act"
      @close="pending = null"
      @stale="load"
    />
  </div>
</template>
