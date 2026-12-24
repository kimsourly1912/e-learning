<script setup lang="ts">
import AdminUsersPage from "~/features/admin/components/AdminUsersPage.vue";

definePageMeta({ layout: "admin", middleware: "signed-in" });
useSeoMeta({ title: "Accounts · Admin · E-learning", robots: "noindex" });
</script>

<template>
  <UContainer class="max-w-6xl">
    <AuthorPageHeader
      title="Accounts"
      description="Every account, newest first."
    />
    <AdminUsersPage />
  </UContainer>
</template>
