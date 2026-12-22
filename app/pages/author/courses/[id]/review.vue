<script setup lang="ts">
import CourseUpdateReviewPage from "~/features/authoring/components/CourseUpdateReviewPage.vue";

// The course update review page. See CourseUpdateReviewPage.vue.

definePageMeta({ layout: "author", middleware: "signed-in" });
useSeoMeta({ title: "Review update · E-learning", robots: "noindex" });
</script>

<template>
  <CourseUpdateReviewPage />
</template>
