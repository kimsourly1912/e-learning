<script setup lang="ts">
import DocsAiAgentsPage from "~/features/docs/components/DocsAiAgentsPage.vue";

// /docs/ai-agents (decision 0074). Server-rendered and indexable like the other public pages, no ads, strict CSP.

definePageMeta({ layout: "public" });

const siteUrl = useRuntimeConfig().public.siteUrl;
const title = "AI agents · E-learning";
const description = "Let an AI make or update your courses, and stay in control of what it saves.";

useSeoMeta({ title, description, ogTitle: title, ogDescription: description });
useHead({
  link: [
    { rel: "canonical", href: `${siteUrl}/docs/ai-agents` },
    { rel: "alternate", type: "text/markdown", href: `${siteUrl}/docs/ai-agents.md` },
  ],
});
</script>

<template>
  <DocsAiAgentsPage />
</template>
