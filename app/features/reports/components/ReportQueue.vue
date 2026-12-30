<script setup lang="ts">
import type { OpenReport } from "#shared/contracts/report";
import { formatDay } from "~/utils/day";
import { rpcErrorCode, useRpc } from "~/utils/rpc";
import { reportErrorMessage } from "~/features/reports/utils/messages";

// The admin's review queue (plan M12; spec "Leaderboard"): open reports grouped by nickname, oldest first. Dismiss says
// the nickname is fine; Reset replaces it with a starting nickname. One decision closes every open report of that
// learner's nickname. The server decides who may review (403 to anyone else) and whether a decision still stands:
// a 409 means someone else got there first, so the list is read again. A reset can't be undone (the old nickname is
// freed), so it asks first, naming the nickname. The server sends at most 100 groups: when the list empties after
// decisions, it is read again, so more waiting reports show without a reload.

/** A decision went through, or someone else's did: the counts around the queue are old. */
const emit = defineEmits<{ decided: [] }>();

const rpc = useRpc();
const route = useRoute();

type Decision = { reportId: string; nickname: string; text: string };

/** Null until the first answer. */
const reports = ref<OpenReport[] | null>(null);
const decisions = ref<Decision[]>([]);
const loading = ref(true);
const blocked = ref<string | null>(null);
const busyId = ref<string | null>(null);
const busyAction = ref<"dismiss" | "reset" | null>(null);
const problem = ref<string | null>(null);
/** Why the queue couldn't be read. What was read before, and what was decided, stay. */
const loadProblem = ref<string | null>(null);
const resetTarget = ref<OpenReport | null>(null);

const confirmOpen = computed({
  get: () => resetTarget.value !== null,
  set: (value) => {
    if (!value) resetTarget.value = null;
  },
});

async function confirmReset() {
  const report = resetTarget.value;
  resetTarget.value = null;
  if (report) await decide({ report, action: "reset" });
}

async function load() {
  loading.value = true;
  loadProblem.value = null;
  try {
    reports.value = (await rpc.report.listOpen()).reports;
  } catch (caught) {
    const code = rpcErrorCode(caught);
    if (code === "UNAUTHENTICATED") await navigateTo({ path: "/sign-in", query: { returnTo: route.fullPath } });
    else if (code === "FORBIDDEN") blocked.value = reportErrorMessage(code);
    else loadProblem.value = "The nickname reports could not be loaded.";
  } finally {
    loading.value = false;
  }
}

/** One day when they all came on it. */
function reportedOn(report: OpenReport) {
  const first = formatDay(report.firstReportedAt);
  const last = formatDay(report.lastReportedAt);
  return first === last ? first : `${first} to ${last}`;
}

interface DecideOptions {
  report: OpenReport;
  action: "dismiss" | "reset";
}

async function decide(options: DecideOptions) {
  const { report, action } = options;
  if (busyId.value) return;
  busyId.value = report.reportId;
  busyAction.value = action;
  problem.value = null;
  try {
    const result = await rpc.report.resolve({ reportId: report.reportId, action });
    const closed = `${result.resolvedCount} ${result.resolvedCount === 1 ? "report" : "reports"} closed`;
    decisions.value.unshift({
      reportId: report.reportId,
      nickname: report.nickname,
      text: result.newNickname ? `Reset: ${report.nickname} is now ${result.newNickname}. ${closed}.` : `Dismissed: ${report.nickname} stays. ${closed}.`,
    });
    emit("decided");
    reports.value = (reports.value ?? []).filter((item) => item.reportId !== report.reportId);
    if (reports.value.length === 0) await load();
  } catch (caught) {
    const code = rpcErrorCode(caught);
    problem.value = reportErrorMessage(code);
    if (code === "UNAUTHENTICATED") await navigateTo({ path: "/sign-in", query: { returnTo: route.fullPath } });
    // Another decision got there first: show what is true now.
    else if (["REPORT_RESOLVED", "REPORT_NOT_FOUND", "NICKNAME_CHANGED"].includes(code)) {
      emit("decided");
      await load();
    }
  } finally {
    busyId.value = null;
    busyAction.value = null;
  }
}

onMounted(load);
</script>

<template>
  <div>
    <LoadingSkeleton
      v-if="loading && !reports"
      label="Loading reports"
      class="divide-y divide-default border border-default bg-default"
      data-testid="reports-loading"
    >
      <div
        v-for="row in 3"
        :key="row"
        class="flex flex-wrap items-center gap-3 p-4"
      >
        <div class="min-w-0 flex-1 basis-60 space-y-2">
          <USkeleton class="h-4 w-32 motion-reduce:animate-none" />
          <USkeleton class="h-3 w-2/3 motion-reduce:animate-none" />
        </div>
        <USkeleton class="h-8 w-20 motion-reduce:animate-none" />
        <USkeleton class="h-8 w-32 motion-reduce:animate-none" />
      </div>
    </LoadingSkeleton>
    <UAlert
      v-else-if="blocked"
      color="warning"
      variant="subtle"
      :title="blocked"
    />
    <template v-else>
      <UAlert
        v-if="problem"
        class="mb-4"
        color="error"
        variant="subtle"
        :title="problem"
        role="alert"
        data-testid="reports-problem"
      />
      <UAlert
        v-if="loadProblem"
        class="mb-4"
        color="error"
        variant="subtle"
        :title="loadProblem"
        :actions="[{ label: 'Try again', color: 'neutral', variant: 'outline', onClick: load }]"
        role="alert"
        data-testid="reports-load-problem"
      />
      <ul
        v-if="decisions.length > 0"
        class="mb-4 space-y-2"
        aria-live="polite"
        data-testid="report-decisions"
      >
        <li
          v-for="decision in decisions"
          :key="decision.reportId"
          class="border-l-2 border-success bg-default p-3 text-sm wrap-anywhere"
        >
          {{ decision.text }}
        </li>
      </ul>
      <div
        v-if="reports?.length === 0 && !loadProblem"
        class="flex flex-col items-center gap-2 border border-dashed border-default bg-default px-6 py-10 text-center text-muted"
        data-testid="reports-empty"
      >
        <AdminEmptyIllustration scene="nicknames" marker="check" />
        <p>No open nickname reports.</p>
      </div>
      <ul
        v-else-if="reports?.length"
        class="divide-y divide-default border border-default bg-default"
        data-testid="report-queue"
      >
        <li
          v-for="report in reports"
          :key="report.reportId"
          class="flex flex-wrap items-center gap-3 p-4"
          :data-testid="`report-${report.nickname}`"
        >
          <div class="min-w-0 flex-1 basis-60">
            <p class="font-mono font-medium break-all">
              {{ report.nickname }}
            </p>
            <p class="text-sm text-muted">
              {{ report.reportCount }} {{ report.reportCount === 1 ? "report" : "reports" }} ·
              {{ reportedOn(report) }}
            </p>
            <p
              v-if="!report.stillInUse"
              class="text-sm text-warning"
            >
              The learner has changed this nickname. Dismiss the report.
            </p>
          </div>
          <div class="flex gap-2 max-sm:w-full">
          <UButton
            class="max-sm:flex-1 max-sm:justify-center"
            size="sm"
            color="neutral"
            variant="outline"
            label="Dismiss"
            :disabled="busyId !== null"
            :loading="busyId === report.reportId && busyAction === 'dismiss'"
            data-testid="report-dismiss"
            @click="decide({ report, action: 'dismiss' })"
          />
          <UButton
            class="max-sm:flex-1 max-sm:justify-center"
            size="sm"
            color="error"
            variant="outline"
            label="Reset nickname"
            :disabled="busyId !== null || !report.stillInUse"
            :loading="busyId === report.reportId && busyAction === 'reset'"
            data-testid="report-reset"
            @click="resetTarget = report"
          />
          </div>
        </li>
      </ul>
    </template>

    <UModal
      v-model:open="confirmOpen"
      title="Reset this nickname?"
      description="The learner gets a new starting nickname and may choose another one at once. You can't undo this."
    >
      <template #body>
        <p class="text-sm">
          Nickname:
          <strong data-testid="reset-nickname">{{ resetTarget?.nickname }}</strong>
        </p>
      </template>
      <template #footer>
        <UButton
          color="neutral"
          variant="outline"
          label="Cancel"
          data-testid="reset-cancel"
          @click="resetTarget = null"
        />
        <UButton
          color="error"
          label="Reset nickname"
          data-testid="reset-confirm"
          @click="confirmReset"
        />
      </template>
    </UModal>
  </div>
</template>
