<script setup lang="ts">
import DocsHomePage from "~/features/docs/components/DocsHomePage.vue";

// /docs (decision 0074). Server-rendered and indexable like the other public pages, no ads, strict CSP.

definePageMeta({ layout: "public" });

const siteUrl = useRuntimeConfig().public.siteUrl;
const title = "Quick start · E-learning";
const description = "Make an API key, import a small course as a draft, and publish it yourself.";

useSeoMeta({ title, description, ogTitle: title, ogDescription: description });
useHead({
  link: [
    { rel: "canonical", href: `${siteUrl}/docs` },
    { rel: "alternate", type: "text/markdown", href: `${siteUrl}/docs.md` },
  ],
});
</script>

<template>
  <DocsHomePage />
</template>
