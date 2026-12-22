<script setup lang="ts">
import CourseEditorPage from "~/features/authoring/components/CourseEditorPage.vue";

// One course in the author area: outline, details, final exam and publishing. See CourseEditorPage.vue.

definePageMeta({ layout: "author", middleware: "signed-in" });
useSeoMeta({ title: "Edit course · E-learning", robots: "noindex" });
</script>

<template>
  <CourseEditorPage />
</template>
