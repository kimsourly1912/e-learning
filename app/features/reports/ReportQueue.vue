<script setup lang="ts">
import type { OpenReport } from "#shared/contracts/report";
import { rpcErrorCode, useRpc } from "~/utils/rpc";
import { formatReportedOn } from "./format";
import { reportErrorMessage } from "./messages";

// The author's review queue (plan M12; spec "Leaderboard"): open reports grouped by nickname, oldest first. Dismiss says
// the nickname is fine; Reset replaces it with a starting nickname. One decision closes every open report of that
// learner's nickname. The server decides who may review (403 to anyone else) and whether a decision still stands:
// a 409 means someone else got there first, so the list is read again.

const rpc = useRpc();
const route = useRoute();

type Decision = { reportId: string; nickname: string; text: string };

const reports = ref<OpenReport[]>([]);
const decisions = ref<Decision[]>([]);
const loading = ref(true);
const blocked = ref<string | null>(null);
const busyId = ref<string | null>(null);
const problem = ref<string | null>(null);

async function load() {
  try {
    reports.value = (await rpc.report.listOpen()).reports;
    blocked.value = null;
  } catch (caught) {
    const code = rpcErrorCode(caught);
    if (code === "UNAUTHENTICATED") await navigateTo({ path: "/sign-in", query: { returnTo: route.fullPath } });
    else blocked.value = reportErrorMessage(code === "FORBIDDEN" ? code : "UNKNOWN");
  } finally {
    loading.value = false;
  }
}

async function decide(report: OpenReport, action: "dismiss" | "reset") {
  if (busyId.value) return;
  busyId.value = report.reportId;
  problem.value = null;
  try {
    const result = await rpc.report.resolve({ reportId: report.reportId, action });
    const closed = `${result.resolvedCount} ${result.resolvedCount === 1 ? "report" : "reports"} closed`;
    decisions.value.unshift({
      reportId: report.reportId,
      nickname: report.nickname,
      text: result.newNickname ? `Reset: ${report.nickname} is now ${result.newNickname}. ${closed}.` : `Dismissed: ${report.nickname} stays. ${closed}.`,
    });
    reports.value = reports.value.filter((item) => item.reportId !== report.reportId);
  } catch (caught) {
    const code = rpcErrorCode(caught);
    problem.value = reportErrorMessage(code);
    if (code === "UNAUTHENTICATED") await navigateTo({ path: "/sign-in", query: { returnTo: route.fullPath } });
    // Another decision got there first: show what is true now.
    else if (["REPORT_RESOLVED", "REPORT_NOT_FOUND", "NICKNAME_CHANGED"].includes(code)) await load();
  } finally {
    busyId.value = null;
  }
}

onMounted(load);
</script>

<template>
  <div>
    <p
      v-if="loading"
      class="text-muted"
    >
      Loading…
    </p>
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
        data-testid="reports-problem"
      />
      <ul
        v-if="decisions.length > 0"
        class="mb-4 space-y-2"
        data-testid="report-decisions"
      >
        <li
          v-for="decision in decisions"
          :key="decision.reportId"
          class="rounded-md bg-success/10 p-3 text-sm"
        >
          {{ decision.text }}
        </li>
      </ul>
      <p
        v-if="reports.length === 0"
        class="text-muted"
        data-testid="reports-empty"
      >
        No open reports.
      </p>
      <ul
        v-else
        class="divide-y divide-default rounded-md border border-default"
        data-testid="report-queue"
      >
        <li
          v-for="report in reports"
          :key="report.reportId"
          class="flex flex-wrap items-center gap-3 p-4"
          :data-testid="`report-${report.nickname}`"
        >
          <div class="min-w-0 flex-1">
            <p class="font-mono font-medium break-all">
              {{ report.nickname }}
            </p>
            <p class="text-sm text-muted">
              {{ report.reportCount }} {{ report.reportCount === 1 ? "report" : "reports" }} ·
              first {{ formatReportedOn(report.firstReportedAt) }} · last {{ formatReportedOn(report.lastReportedAt) }}
            </p>
            <p
              v-if="!report.stillInUse"
              class="text-sm text-warning"
            >
              The learner has changed this nickname. Dismiss the report.
            </p>
          </div>
          <UButton
            color="neutral"
            variant="outline"
            label="Dismiss"
            :disabled="busyId !== null"
            :loading="busyId === report.reportId"
            data-testid="report-dismiss"
            @click="decide(report, 'dismiss')"
          />
          <UButton
            color="error"
            label="Reset nickname"
            :disabled="busyId !== null || !report.stillInUse"
            data-testid="report-reset"
            @click="decide(report, 'reset')"
          />
        </li>
      </ul>
    </template>
  </div>
</template>
