<script setup lang="ts">
import { useSignedIn } from "~/features/auth";
import { signUpPath } from "~/features/catalog";
import { BoardTable, formatWeekStart, PlaceCard } from "~/features/leaderboard";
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

// Lazy, so the page shows "Loading…" while the boards load instead of a blank screen.
const { data, error, status, refresh } = useAsyncData("leaderboard", async () => {
  const [weekly, allTime] = await Promise.all([rpc.leaderboard.weekly(), rpc.leaderboard.allTime()]);
  return { weekly, allTime };
}, { lazy: true });

const board = computed(() => (tab.value === "weekly" ? data.value?.weekly : data.value?.allTime));
const me = computed(() => board.value?.me ?? null);
// Only a verified learner may report; the server checks it again.
const canReport = computed(() => Boolean(data.value?.weekly.me?.emailVerified));

const reportTarget = ref<string | null>(null);
const reported = ref<Set<string>>(new Set());
const toast = useToast();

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

    <UAlert
      v-if="error"
      class="mt-6"
      color="error"
      variant="subtle"
      title="The leaderboard didn't load."
      data-testid="board-error"
    >
      <template #actions>
        <UButton
          size="xs"
          color="error"
          variant="outline"
          label="Try again"
          :loading="status === 'pending'"
          data-testid="board-retry"
          @click="refresh()"
        />
      </template>
    </UAlert>
    <p
      v-else-if="!data"
      class="mt-6 text-muted"
      role="status"
      data-testid="board-loading"
    >
      Loading the leaderboard…
    </p>
    <template v-else-if="data">
      <UTabs
        v-model="tab"
        :items="TABS"
        :content="false"
        variant="link"
        color="neutral"
        class="mt-6"
      />

      <PlaceCard
        v-if="me"
        class="mt-4"
        :me="me"
        :scope="tab === 'weekly' ? 'this week' : 'all time'"
      />

      <p
        v-if="tab === 'weekly'"
        class="mt-4 text-sm text-muted"
      >
        The week started on Monday {{ formatWeekStart(data.weekly.weekStart) }} and resets every Monday at 00:00 Cambodia time.
      </p>

      <section class="mt-4">
        <BoardTable
          v-if="tab === 'weekly'"
          :entries="data.weekly.entries"
          :can-report="canReport"
          :reported="reported"
          empty-text="No one has points this week yet. Finish a lesson to be first."
          test-id="board-weekly"
          @report="reportTarget = $event"
        />
        <BoardTable
          v-else
          :entries="data.allTime.entries"
          :can-report="canReport"
          :reported="reported"
          empty-text="No one has points yet. Finish a lesson to be first."
          test-id="board-all-time"
          @report="reportTarget = $event"
        />
      </section>

      <section
        v-if="tab === 'weekly'"
        class="mt-6 border border-default bg-default p-5"
        data-testid="last-week"
      >
        <h2 class="text-base font-semibold">
          Last week's top 3
        </h2>
        <p class="mb-3 text-sm tabular-nums text-muted">
          Week of {{ formatWeekStart(data.weekly.lastWeek.weekStart) }}
        </p>
        <BoardTable
          :entries="data.weekly.lastWeek.entries"
          :can-report="canReport"
          :reported="reported"
          empty-text="No one was on the board last week."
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
