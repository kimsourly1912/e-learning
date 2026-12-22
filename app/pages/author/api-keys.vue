<script setup lang="ts">
import ApiKeysPage from "~/features/api-keys/components/ApiKeysPage.vue";

// The author's API keys: list, create and revoke. See ApiKeysPage.vue.

definePageMeta({ layout: "author", middleware: "signed-in" });
useSeoMeta({ title: "API keys · E-learning", robots: "noindex" });
</script>

<template>
  <ApiKeysPage />
</template>
