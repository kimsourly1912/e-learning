<script setup lang="ts">
import AdminUsersPage from "~/features/admin/components/AdminUsersPage.vue";

definePageMeta({ layout: "admin", middleware: "signed-in" });
useSeoMeta({ title: "Users · Admin · E-learning", robots: "noindex" });
</script>

<template>
  <UContainer class="max-w-6xl">
    <AuthorPageHeader
      title="Users"
      description="Every account, newest first."
    />
    <AdminUsersPage />
  </UContainer>
</template>
