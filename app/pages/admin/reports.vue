<script setup lang="ts">
import { ReportQueue } from "~/features/reports";

// Nickname reports to review (plan M12; the admin's since M27). SPA (routeRules); the server allows only an admin.

definePageMeta({ layout: "admin", middleware: "signed-in" });
useSeoMeta({ title: "Nickname reports · Admin · E-learning", robots: "noindex" });
</script>

<template>
  <UContainer class="max-w-4xl">
    <AuthorPageHeader
      title="Nickname reports"
      description="Learners flagged these nicknames on the leaderboard, oldest first. Dismiss keeps a nickname. Reset gives the learner a new starting nickname and they may choose another one at once. One decision closes every open report of that nickname."
    />
    <ReportQueue />
  </UContainer>
</template>
