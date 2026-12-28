<script setup lang="ts">
import AdminUserPage from "~/features/admin/components/AdminUserPage.vue";

definePageMeta({ layout: "admin", middleware: "signed-in" });
useSeoMeta({ title: "Account · Admin · E-learning", robots: "noindex" });
</script>

<template>
  <div>
    <AuthorPageHeader
      compact
      title="Account"
      :back="{ to: '/admin/users', label: 'Accounts' }"
    />
    <AdminUserPage />
  </div>
</template>
