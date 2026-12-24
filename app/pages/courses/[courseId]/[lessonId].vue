<script setup lang="ts">
import PublicLessonPage from "~/features/learn/components/PublicLessonPage.vue";

// The public page of a lesson of a published course. See PublicLessonPage.vue.

definePageMeta({ layout: "public", layoutProps: { stickyHeaderFromLg: true } });
</script>

<template>
  <PublicLessonPage />
</template>
