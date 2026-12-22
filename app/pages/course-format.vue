<script setup lang="ts">
import CourseFormatPage from "~/features/course-format/components/CourseFormatPage.vue";

// "Make a course with AI" (M26) and the public course file format (M19, decision 0056), for authors and for the AI
// agents that write courses for them. Server-rendered and indexable like the other public pages (the site-wide switch
// decides), no ads, strict CSP: it holds text and one file box.

definePageMeta({ layout: "public" });

const siteUrl = useRuntimeConfig().public.siteUrl;
const title = "Make a course with AI · E-learning";
const description = "Let your AI write a course and save it as a draft on E-learning. Or write one as a .zip: the course file format, its limits, and a check without an account.";

useSeoMeta({ title, description, ogTitle: title, ogDescription: description });
useHead({ link: [{ rel: "canonical", href: `${siteUrl}/course-format` }] });
</script>

<template>
  <CourseFormatPage />
</template>
