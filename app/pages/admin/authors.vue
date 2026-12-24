<script setup lang="ts">
import AdminAuthorsPage from "~/features/admin/components/AdminAuthorsPage.vue";

definePageMeta({ layout: "admin", middleware: "signed-in" });
useSeoMeta({ title: "Authors · Admin · E-learning", robots: "noindex" });
</script>

<template>
  <div>
    <AuthorPageHeader
      title="Authors"
      description="Who was made an author, and who asks to be one."
    />
    <AdminAuthorsPage />
  </div>
</template>
