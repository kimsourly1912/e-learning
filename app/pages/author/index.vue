<script setup lang="ts">
import AuthorCoursesPage from "~/features/authoring/components/AuthorCoursesPage.vue";

// The author area's home. See AuthorCoursesPage.vue.

definePageMeta({ layout: "author", middleware: "author" });
useSeoMeta({ title: "Author · E-learning", robots: "noindex" });
</script>

<template>
  <AuthorCoursesPage />
</template>
