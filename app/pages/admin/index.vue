<script setup lang="ts">
import { AdminStats, ApplicationList } from "~/features/admin";

definePageMeta({ layout: "admin", middleware: "signed-in" });
useSeoMeta({ title: "Applications · Admin · E-learning", robots: "noindex" });
</script>

<template>
  <UContainer class="max-w-6xl">
    <AuthorPageHeader
      title="Applications"
      description="People asking to become authors. Waiting requests come first, oldest first."
    />
    <AdminStats class="mb-8" />
    <ApplicationList />
  </UContainer>
</template>
