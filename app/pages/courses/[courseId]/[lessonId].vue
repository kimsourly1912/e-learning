<script setup lang="ts">
import PublicLessonPage from "~/features/learn/components/PublicLessonPage.vue";

// The public page of a document lesson. See PublicLessonPage.vue.

definePageMeta({ layout: "public", layoutProps: { stickyHeaderFromLg: true } });
</script>

<template>
  <PublicLessonPage />
</template>
