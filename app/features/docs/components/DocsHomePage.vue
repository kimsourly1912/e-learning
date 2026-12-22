<script setup lang="ts">
import { fillSiteUrl } from "#shared/docs-pages/fill";
import generated from "#shared/docs-pages/generated/index.tree.json";
import type { DocsPageTree } from "#shared/docs-pages/types";
import DocsFrame from "./DocsFrame.vue";

// /docs, the quick start (decision 0074). Its text is content/docs/index.md, built by `pnpm format:build`.

const { siteUrl } = useRuntimeConfig().public;
const page = fillSiteUrl({ value: generated as unknown as DocsPageTree, siteUrl });
</script>

<template>
  <DocsFrame
    current="index"
    :page="page"
  />
</template>
