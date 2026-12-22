<script setup lang="ts">
import DocsAutomationPage from "~/features/docs/components/DocsAutomationPage.vue";

// /docs/automation (decision 0074). Server-rendered and indexable like the other public pages, no ads, strict CSP.

definePageMeta({ layout: "public" });

const siteUrl = useRuntimeConfig().public.siteUrl;
const title = "Automation · E-learning";
const description = "Keep a course up to date from a file in your repository, without opening the site for each change.";

useSeoMeta({ title, description, ogTitle: title, ogDescription: description });
useHead({
  link: [
    { rel: "canonical", href: `${siteUrl}/docs/automation` },
    { rel: "alternate", type: "text/markdown", href: `${siteUrl}/docs/automation.md` },
  ],
});
</script>

<template>
  <DocsAutomationPage />
</template>
