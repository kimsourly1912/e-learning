<script setup lang="ts">
import { ApplicationReview } from "~/features/admin";

definePageMeta({ layout: "admin", middleware: "signed-in" });
useSeoMeta({ title: "Application · Admin · E-learning", robots: "noindex" });

const route = useRoute();
const id = computed(() => String(route.params.id));
</script>

<template>
  <UContainer class="max-w-2xl">
    <AuthorPageHeader
      title="Application"
      :back="{ to: '/admin/authors?view=requests', label: 'Authors' }"
    />
    <ApplicationReview
      :id="id"
      :key="id"
    />
  </UContainer>
</template>
