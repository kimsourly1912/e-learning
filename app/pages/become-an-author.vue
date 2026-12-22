<script setup lang="ts">
import { BecomeAuthor } from "~/features/authors";

// SPA, never indexed (routeRules). The page shows the Turnstile widget, so links to it are full page loads
// (shared/utils/turnstile-pages.ts).

definePageMeta({ middleware: "signed-in" });
useSeoMeta({ title: "Become an author · E-learning", robots: "noindex" });
</script>

<template>
  <UContainer class="max-w-xl">
    <h1 class="mb-6 text-3xl font-semibold tracking-tight">
      Become an author
    </h1>
    <BecomeAuthor />
  </UContainer>
</template>
