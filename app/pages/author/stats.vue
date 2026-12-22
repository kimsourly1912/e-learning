<script setup lang="ts">
import AuthorStatsPage from "~/features/stats/components/AuthorStatsPage.vue";

// The author stats page. See AuthorStatsPage.vue.

definePageMeta({ layout: "author", middleware: "signed-in" });
useSeoMeta({ title: "Stats · E-learning", robots: "noindex" });
</script>

<template>
  <AuthorStatsPage />
</template>
