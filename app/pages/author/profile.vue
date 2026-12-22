<script setup lang="ts">
import { AuthorProfileForm } from "~/features/authors";

definePageMeta({ layout: "author", middleware: "signed-in" });
useSeoMeta({ title: "Author profile · E-learning", robots: "noindex" });
</script>

<template>
  <UContainer class="max-w-2xl">
    <AuthorPageHeader
      title="Public profile"
      :back="{ to: '/author', label: 'Author area' }"
      description="What learners see about you."
    />
    <AuthorProfileForm />
  </UContainer>
</template>
