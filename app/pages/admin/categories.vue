<script setup lang="ts">
import AdminCategoriesPage from "~/features/admin/components/AdminCategoriesPage.vue";

definePageMeta({ layout: "admin", middleware: "admin" });
useSeoMeta({ title: "Categories · Admin · E-learning", robots: "noindex" });
</script>

<template>
  <div>
    <AuthorPageHeader
      compact
      title="Categories"
      description="Groups of courses in the catalog."
    />
    <AdminCategoriesPage />
  </div>
</template>
