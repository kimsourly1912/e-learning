<script setup lang="ts">
import type { MyPoints } from "#shared/contracts/progress";
import { BADGE_INFO, formatWeekStart } from "./badges";

// Points, streak and badges on My learning. The server worked out every number; this only shows them.

defineProps<{ points: MyPoints }>();
</script>

<template>
  <div data-testid="my-points">
    <UAlert
      v-if="!points.emailVerified"
      color="warning"
      variant="subtle"
      title="Verify your email. What you finished before is paid when you verify."
      data-testid="points-unverified"
    >
      <template #actions>
        <UButton
          href="/settings"
          external
          size="xs"
          color="warning"
          variant="outline"
          label="Verify in settings"
        />
      </template>
    </UAlert>
    <dl class="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4">
      <div class="border border-default bg-default p-4">
        <dt class="text-[11px] font-medium uppercase tracking-[.08em] text-muted">
          Total points
        </dt>
        <dd
          class="mt-1 text-2xl font-semibold tabular-nums"
          data-testid="points-total"
        >
          {{ points.totalPoints }}
        </dd>
      </div>
      <div class="border border-default bg-default p-4">
        <dt class="text-[11px] font-medium uppercase tracking-[.08em] text-muted">
          This week
        </dt>
        <dd
          class="mt-1 text-2xl font-semibold tabular-nums"
          data-testid="points-week"
        >
          {{ points.weekPoints }}
        </dd>
      </div>
      <div class="border border-default bg-default p-4">
        <dt class="text-[11px] font-medium uppercase tracking-[.08em] text-muted">
          Streak
        </dt>
        <dd
          class="mt-1 text-2xl font-semibold tabular-nums text-orange-700"
          data-testid="points-streak"
        >
          {{ points.currentStreak }} {{ points.currentStreak === 1 ? "day" : "days" }}
        </dd>
      </div>
      <div class="border border-default bg-default p-4">
        <dt class="text-[11px] font-medium uppercase tracking-[.08em] text-muted">
          Longest streak
        </dt>
        <dd
          class="mt-1 text-2xl font-semibold tabular-nums"
          data-testid="points-longest"
        >
          {{ points.longestStreak }} {{ points.longestStreak === 1 ? "day" : "days" }}
        </dd>
      </div>
    </dl>
    <p class="mt-2 text-xs text-muted">
      A streak day needs a finished lesson or a passed quiz. Up to 20 lessons a day pay points.
    </p>

    <h3 class="mt-6 text-[11px] font-medium uppercase tracking-[.08em] text-muted">
      Badges
    </h3>
    <p
      v-if="points.badges.length === 0"
      class="mt-2 text-muted"
      data-testid="badges-empty"
    >
      No badges yet. Finish a lesson to get your first one.
    </p>
    <ul
      v-else
      class="mt-3 grid gap-3 sm:grid-cols-3"
      data-testid="badges"
    >
      <li
        v-for="(badge, index) in points.badges"
        :key="`${badge.badge}-${badge.weekStart ?? index}`"
        class="flex items-start gap-3 border border-default bg-default p-3"
        :data-testid="`badge-${badge.badge}`"
      >
        <UIcon
          :name="BADGE_INFO[badge.badge].icon"
          class="mt-0.5 size-6 shrink-0 text-orange-700"
        />
        <div>
          <p class="font-medium">
            {{ BADGE_INFO[badge.badge].label }}
          </p>
          <p class="text-sm text-muted">
            {{ badge.weekStart ? `Week of ${formatWeekStart(badge.weekStart)}` : BADGE_INFO[badge.badge].description }}
          </p>
        </div>
      </li>
    </ul>
  </div>
</template>
