<script setup lang="ts">
import LeaderboardPage from "~/features/leaderboard/components/LeaderboardPage.vue";

// The leaderboards. See LeaderboardPage.vue.

useSeoMeta({ title: "Leaderboard · E-learning", description: "See who is learning the most this week and of all time." });
</script>

<template>
  <LeaderboardPage />
</template>
