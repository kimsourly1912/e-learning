<script setup lang="ts">
import AdminReportsPage from "~/features/admin/components/AdminReportsPage.vue";

// What learners reported (M12; course reports since M28). SPA (routeRules); the server allows only an admin.

definePageMeta({ layout: "admin", middleware: "admin" });
useSeoMeta({ title: "Reports · Admin · E-learning", robots: "noindex" });
</script>

<template>
  <div>
    <AuthorPageHeader
      compact
      title="Reports"
      description="Courses and leaderboard nicknames that learners flagged. Dismissing keeps things as they are."
    />
    <AdminReportsPage />
  </div>
</template>
