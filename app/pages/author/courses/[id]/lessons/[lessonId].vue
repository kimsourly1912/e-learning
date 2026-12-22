<script setup lang="ts">
import LessonEditorPage from "~/features/authoring/components/LessonEditorPage.vue";

// One lesson in the author area: its text or questions, its settings and its files. See LessonEditorPage.vue.

definePageMeta({ layout: "lesson-editor", middleware: "signed-in" });
useSeoMeta({ title: "Edit lesson · E-learning", robots: "noindex" });
</script>

<template>
  <LessonEditorPage />
</template>
