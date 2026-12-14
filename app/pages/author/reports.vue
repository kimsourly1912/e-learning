<script setup lang="ts">
import { ReportQueue } from "~/features/reports";

// Nickname reports to review (plan M12). The author area is SPA (routeRules); the server allows only the author.

definePageMeta({ layout: "author" });
useSeoMeta({ title: "Nickname reports · E-learning", robots: "noindex" });
</script>

<template>
  <UContainer class="max-w-4xl">
    <NuxtLink
      to="/author"
      class="text-sm text-muted hover:text-default"
    >
      ← Author area
    </NuxtLink>
    <h1 class="mt-2 text-3xl font-semibold tracking-tight">
      Nickname reports
    </h1>
    <p class="mt-1 text-sm text-muted">
      Learners flagged these nicknames on the leaderboard, oldest first. Dismiss keeps a nickname. Reset gives the learner a
      new starting nickname and they may choose another one at once. One decision closes every open report of that nickname.
    </p>
    <ReportQueue class="mt-6" />
  </UContainer>
</template>
