<script setup lang="ts">
import AdminCoursesPage from "~/features/admin/components/AdminCoursesPage.vue";

definePageMeta({ layout: "admin", middleware: "signed-in" });
useSeoMeta({ title: "Courses · Admin · E-learning", robots: "noindex" });
</script>

<template>
  <div>
    <AuthorPageHeader
      compact
      title="Courses"
      description="Published and unpublished courses, newest first. Drafts never show here: only their author can see them."
    />
    <AdminCoursesPage />
  </div>
</template>
