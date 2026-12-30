<script setup lang="ts">
import AdminAuditPage from "~/features/admin/components/AdminAuditPage.vue";

definePageMeta({ layout: "admin", middleware: "admin" });
useSeoMeta({ title: "Audit log · Admin · E-learning", robots: "noindex" });
</script>

<template>
  <div>
    <AuthorPageHeader
      compact
      title="Audit log"
      description="What admins and authors did, newest first."
    />
    <AdminAuditPage />
  </div>
</template>
