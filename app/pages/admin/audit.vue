<script setup lang="ts">
import AdminAuditPage from "~/features/admin/components/AdminAuditPage.vue";

definePageMeta({ layout: "admin", middleware: "signed-in" });
useSeoMeta({ title: "Audit log · Admin · E-learning", robots: "noindex" });
</script>

<template>
  <UContainer class="max-w-6xl">
    <AuthorPageHeader
      title="Audit log"
      description="What authors and admins did, newest first. Nothing here can be changed."
    />
    <AdminAuditPage />
  </UContainer>
</template>
