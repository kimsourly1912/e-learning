<script setup lang="ts">
import { useSignedIn } from "~/features/auth";
import { signUpPath } from "~/features/catalog";
import { BoardStateIcon, BoardTable, formatWeekStart, PlaceCard } from "~/features/leaderboard";
import { ReportDialog } from "~/features/reports";
import { useRpc } from "~/utils/rpc";

// The leaderboards (plan M12; spec "Leaderboard"): weekly and all-time, the top 50 and your own place. Visitors see
// both boards and a "Join this week" button. The page is a SPA with no shared cache (routeRules), so hiding from the
// board shows at once, and `me` (your place) comes from the browser's own call with its session.
// The server decides every rank, who is hidden and who may report; this page only shows its answers.

useSeoMeta({ title: "Leaderboard · E-learning", description: "See who is learning the most this week and of all time." });

const rpc = useRpc();
const signedIn = useSignedIn();

const tab = ref<"weekly" | "allTime">("weekly");
const TABS = [
  { label: "Weekly", value: "weekly" },
  { label: "All-time", value: "allTime" },
];

// Fetch the boards independently and keep their session-specific results scoped to this visit.
const visit = useId();
const weekly = useAsyncData(`leaderboard:weekly:${visit}`, (_nuxt, { signal }) => rpc.leaderboard.weekly(undefined, { signal }), { lazy: true });
const allTime = useAsyncData(`leaderboard:all-time:${visit}`, (_nuxt, { signal }) => rpc.leaderboard.allTime(undefined, { signal }), { lazy: true });

const isWeekly = computed(() => tab.value === "weekly");
const weeklyBoard = weekly.data;
const selected = computed(() => isWeekly.value ? weekly : allTime);
const board = computed(() => selected.value.data.value);
const boardError = computed(() => selected.value.error.value);
const retrying = computed(() => selected.value.status.value === "pending");
const me = computed(() => board.value?.me ?? null);
// Only a verified learner may report; the server checks it again.
const canReport = computed(() => Boolean(me.value?.emailVerified));

const reportTarget = ref<string | null>(null);
const reported = ref<Set<string>>(new Set());
const toast = useToast();

function retryBoard() {
  return selected.value.refresh();
}

function onReported(nickname: string) {
  reported.value = new Set(reported.value).add(nickname);
}

function onSent() {
  toast.add({ title: "Thanks. The author will review it.", color: "success" });
}
</script>

<template>
  <UContainer class="max-w-3xl">
    <div class="flex flex-wrap items-center justify-between gap-3">
      <h1 class="text-3xl font-semibold tracking-tight">
        Leaderboard
      </h1>
      <UButton
        v-if="!signedIn"
        :href="signUpPath('/leaderboard')"
        external
        icon="i-lucide-trophy"
        label="Join this week"
        data-testid="join-week"
      />
    </div>
    <UTabs
      v-model="tab"
      :items="TABS"
      :content="false"
      variant="link"
      color="neutral"
      class="mt-6"
    />

    <UAlert
      v-if="boardError"
      class="mt-4"
      color="error"
      variant="subtle"
      :title="isWeekly ? 'Couldn’t load the weekly leaderboard' : 'Couldn’t load the all-time leaderboard'"
      role="alert"
      data-testid="board-error"
    >
      <template #leading>
        <BoardStateIcon kind="error" />
      </template>
      <template #actions>
        <UButton
          type="button"
          color="neutral"
          variant="outline"
          label="Try again"
          :loading="retrying"
          data-testid="board-retry"
          @click="retryBoard"
        />
      </template>
    </UAlert>
    <div
      v-else-if="!board"
      class="mt-4"
      data-testid="board-loading"
    >
      <p class="text-sm text-muted" role="status">
        {{ isWeekly ? 'Loading the weekly leaderboard…' : 'Loading the all-time leaderboard…' }}
      </p>
      <div class="mt-3 divide-y divide-default border border-default bg-default" aria-hidden="true">
        <div
          v-for="row in 4"
          :key="row"
          class="flex items-center gap-3 p-3"
        >
          <USkeleton class="h-4 w-8 shrink-0 motion-reduce:animate-none" />
          <USkeleton class="size-9 shrink-0 motion-reduce:animate-none" />
          <USkeleton class="h-4 w-28 max-w-full min-w-0 motion-reduce:animate-none" />
          <USkeleton class="ms-auto h-4 w-12 shrink-0 motion-reduce:animate-none" />
        </div>
      </div>
    </div>
    <template v-else>
      <PlaceCard
        v-if="me"
        class="mt-4"
        :me="me"
        :scope="isWeekly ? 'this week' : 'all time'"
      />

      <p
        v-if="isWeekly && weeklyBoard"
        class="mt-4 text-sm text-muted"
      >
        The week started on Monday {{ formatWeekStart(weeklyBoard.weekStart) }} and resets every Monday at 00:00 Cambodia time.
      </p>

      <section class="mt-4" :aria-label="isWeekly ? 'Weekly rankings' : 'All-time rankings'">
        <BoardTable
          :entries="board.entries"
          :can-report="canReport"
          :reported="reported"
          :empty-title="isWeekly ? 'No rankings this week' : 'No rankings yet'"
          empty-description="Finish lessons or pass quizzes to earn points."
          :test-id="isWeekly ? 'board-weekly' : 'board-all-time'"
          @report="reportTarget = $event"
        />
      </section>

      <section
        v-if="isWeekly && weeklyBoard"
        class="mt-6 border border-default bg-default p-5"
        data-testid="last-week"
      >
        <h2 class="text-base font-semibold">
          Last week's top 3
        </h2>
        <p class="mb-3 text-sm tabular-nums text-muted">
          Week of {{ formatWeekStart(weeklyBoard.lastWeek.weekStart) }}
        </p>
        <BoardTable
          :entries="weeklyBoard.lastWeek.entries"
          :can-report="canReport"
          :reported="reported"
          empty-title="No rankings last week"
          compact
          test-id="board-last-week"
          @report="reportTarget = $event"
        />
      </section>
    </template>

    <ReportDialog
      :nickname="reportTarget"
      @close="reportTarget = null"
      @reported="onReported"
      @sent="onSent"
    />
  </UContainer>
</template>
