<script setup lang="ts">
import LessonFormatPage from "~/features/lesson-format/components/LessonFormatPage.vue";

// The public lesson file format. See LessonFormatPage.vue.

definePageMeta({ layout: "public" });

const siteUrl = useRuntimeConfig().public.siteUrl;
const title = "Lesson file format (lesson/v1) · E-learning";
const description = "How to write a lesson file for E-learning: the front matter, every block that is allowed, the problems a check reports and how to fix them. Check a file here, without an account.";

useSeoMeta({ title, description, ogTitle: title, ogDescription: description });
useHead({ link: [{ rel: "canonical", href: `${siteUrl}/lesson-format` }] });
</script>

<template>
  <LessonFormatPage />
</template>
