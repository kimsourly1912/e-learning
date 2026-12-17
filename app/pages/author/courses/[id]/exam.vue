<script setup lang="ts">
import { ExamQuestionPool } from "~/features/authoring";

definePageMeta({ layout: "author" });
useSeoMeta({ title: "Final exam · E-learning", robots: "noindex" });
const route = useRoute();
const courseId = computed(() => String(route.params.id));
</script>

<template>
  <ExamQuestionPool :key="courseId" :course-id="courseId" />
</template>
