<script setup lang="ts">
import { AuthorProfileForm } from "~/features/authors";

definePageMeta({ layout: "author", middleware: "author" });
useSeoMeta({ title: "Author profile · E-learning", robots: "noindex" });
</script>

<template>
  <UContainer>
    <AuthorPageHeader
      compact
      title="Public profile"
      description="What learners see about you."
    />
    <AuthorProfileForm class="max-w-2xl" />
  </UContainer>
</template>
