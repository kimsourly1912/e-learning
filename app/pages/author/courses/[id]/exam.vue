<script setup lang="ts">
import ExamQuestionsPage from "~/features/authoring/components/ExamQuestionsPage.vue";

// The final exam questions page. See ExamQuestionsPage.vue.

definePageMeta({ layout: "author", middleware: "signed-in" });
useSeoMeta({ title: "Final exam · E-learning", robots: "noindex" });
</script>

<template>
  <ExamQuestionsPage />
</template>
