<script setup lang="ts">
import type { BoardMe } from "#shared/contracts/leaderboard";

// "Your place" for a signed-in learner, one state at a time (handoff part A). A visitor and the author get no card
// (`me` is null), so the page doesn't render this for them. /settings shows Turnstile and needs its own CSP: a plain
// link, a full page load.

defineProps<{ me: NonNullable<BoardMe>; scope: "this week" | "all time" }>();
</script>

<template>
  <section
    class="border border-default bg-default p-5"
    data-testid="place-card"
  >
    <h2 class="text-[11px] font-medium uppercase tracking-[.08em] text-muted">
      Your place, {{ scope }}
    </h2>
    <template v-if="!me.emailVerified">
      <p
        class="mt-1 font-medium"
        data-testid="place-unverified"
      >
        Verify your email to earn points and join the leaderboard.
      </p>
      <UButton
        href="/settings"
        external
        class="mt-3"
        size="sm"
        label="Verify in settings"
      />
    </template>
    <template v-else-if="me.hidden">
      <p
        class="mt-1 font-medium"
        data-testid="place-hidden"
      >
        You're hidden from the leaderboard.
      </p>
      <p class="text-sm text-muted">
        You still earn points: {{ me.points }} {{ scope }}.
      </p>
      <UButton
        href="/settings"
        external
        class="mt-3"
        size="sm"
        color="neutral"
        variant="outline"
        label="Change in settings"
      />
    </template>
    <p
      v-else-if="me.rank !== null"
      class="mt-1 text-lg font-semibold tabular-nums"
      data-testid="place-rank"
    >
      #{{ me.rank }} <span class="text-base font-normal text-muted">with {{ me.points }} points</span>
    </p>
    <p
      v-else
      class="mt-1 font-medium"
      data-testid="place-none"
    >
      Earn points to join. Finish a lesson to get on the board.
    </p>
    <UButton
      v-if="me.emailVerified"
      to="/my-learning"
      class="mt-3"
      size="sm"
      color="neutral"
      variant="outline"
      label="Continue learning"
      data-testid="place-continue"
    />
  </section>
</template>
