<script setup lang="ts">
import { CourseReports } from "~/features/admin";
import { ReportQueue } from "~/features/reports";

// What learners reported (M12; course reports since M28). SPA (routeRules); the server allows only an admin.

definePageMeta({ layout: "admin", middleware: "signed-in" });
useSeoMeta({ title: "Reports · Admin · E-learning", robots: "noindex" });
</script>

<template>
  <UContainer class="max-w-4xl">
    <AuthorPageHeader
      title="Reports"
      description="Courses and leaderboard nicknames that learners flagged. Dismissing keeps things as they are."
    />
    <CourseReports />
    <section
      class="mt-8"
      aria-labelledby="nickname-reports-heading"
    >
      <h2
        id="nickname-reports-heading"
        class="text-base font-semibold"
      >
        Nicknames
      </h2>
      <p class="mt-1 mb-3 text-sm text-muted">
        Oldest first. Reset gives the learner a new starting nickname and they may choose another one at once. One decision
        closes every open report of that nickname.
      </p>
      <ReportQueue />
    </section>
  </UContainer>
</template>
