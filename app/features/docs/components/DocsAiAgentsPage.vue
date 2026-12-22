<script setup lang="ts">
import { fillSiteUrl } from "#shared/docs-pages/fill";
import generated from "#shared/docs-pages/generated/ai-agents.tree.json";
import type { DocsPageTree } from "#shared/docs-pages/types";
import DocsFrame from "./DocsFrame.vue";

// /docs/ai-agents, the AI agents page (decision 0074). Its text is content/docs/ai-agents.md, built by `pnpm format:build`.

const { siteUrl } = useRuntimeConfig().public;
const page = fillSiteUrl({ value: generated as unknown as DocsPageTree, siteUrl });
</script>

<template>
  <DocsFrame
    current="ai-agents"
    :page="page"
  />
</template>
