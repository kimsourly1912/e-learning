<script setup lang="ts">
import ExamPage from "~/features/learn/components/ExamPage.vue";

// The final exam page. See ExamPage.vue.

definePageMeta({ layout: "learn", middleware: "signed-in" });
useSeoMeta({ robots: "noindex" });
</script>

<template>
  <ExamPage />
</template>
