<script setup lang="ts">
import HomePage from "~/features/catalog/components/HomePage.vue";

// Home. See HomePage.vue.

definePageMeta({ layout: "public" });

const siteUrl = useRuntimeConfig().public.siteUrl;
useSeoMeta({
  title: "E-learning: free courses with certificates",
  description: "Free courses with videos, quizzes and verifiable certificates.",
  ogTitle: "E-learning: free courses with certificates",
  ogDescription: "Free courses with videos, quizzes and verifiable certificates.",
  ogType: "website",
  ogUrl: `${siteUrl}/`,
});
useHead({ link: [{ rel: "canonical", href: `${siteUrl}/` }] });
</script>

<template>
  <HomePage />
</template>
