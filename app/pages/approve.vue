<script setup lang="ts">
import ApprovePage from "~/features/device-grants/components/ApprovePage.vue";

// The Allow page an AI's link opens (M26, decision 0066). SPA, never indexed (routeRules).

definePageMeta({ middleware: "signed-in" });
useSeoMeta({ title: "Allow your AI · E-learning", robots: "noindex" });
</script>

<template>
  <ApprovePage />
</template>
