<script setup lang="ts">
import AdminOverviewPage from "~/features/admin/components/AdminOverviewPage.vue";

definePageMeta({ layout: "admin", middleware: "signed-in" });
useSeoMeta({ title: "Overview · Admin · E-learning", robots: "noindex" });
</script>

<template>
  <UContainer class="max-w-4xl">
    <AuthorPageHeader
      title="Overview"
      description="What waits for you, and the site now."
    />
    <AdminOverviewPage />
  </UContainer>
</template>
