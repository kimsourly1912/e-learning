<script setup lang="ts">
import LessonPlayerPage from "~/features/learn/components/LessonPlayerPage.vue";

// The lesson player. See LessonPlayerPage.vue.

definePageMeta({ layout: "learn", layoutProps: { stickyHeaderFromLg: true } });
useSeoMeta({ robots: "noindex" });
</script>

<template>
  <LessonPlayerPage />
</template>
