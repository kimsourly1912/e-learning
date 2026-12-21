<script setup lang="ts">
import { ReportQueue } from "~/features/reports";

// Nickname reports to review (plan M12). The author area is SPA (routeRules); the server allows only the author.

definePageMeta({ layout: "author", middleware: "signed-in" });
useSeoMeta({ title: "Nickname reports · E-learning", robots: "noindex" });
</script>

<template>
  <UContainer class="max-w-4xl">
    <AuthorPageHeader
      title="Nickname reports"
      :back="{ to: '/author', label: 'Author area' }"
      description="Learners flagged these nicknames on the leaderboard, oldest first. Dismiss keeps a nickname. Reset gives the learner a new starting nickname and they may choose another one at once. One decision closes every open report of that nickname."
    />
    <ReportQueue />
  </UContainer>
</template>
