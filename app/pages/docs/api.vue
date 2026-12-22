<script setup lang="ts">
import DocsApiPage from "~/features/docs/components/DocsApiPage.vue";

// /docs/api (decision 0074). Server-rendered and indexable like the other public pages, no ads, strict CSP.

definePageMeta({ layout: "public" });

const siteUrl = useRuntimeConfig().public.siteUrl;
const title = "API reference · E-learning";
const description = "The calls, permissions, limits and errors of the course API, with JavaScript and Python examples.";

useSeoMeta({ title, description, ogTitle: title, ogDescription: description });
useHead({
  link: [
    { rel: "canonical", href: `${siteUrl}/docs/api` },
    { rel: "alternate", type: "text/markdown", href: `${siteUrl}/docs/api.md` },
  ],
});
</script>

<template>
  <DocsApiPage />
</template>
