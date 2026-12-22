<script setup lang="ts">
import ResetPasswordPage from "~/features/auth/components/ResetPasswordPage.vue";

// The reset password page. See ResetPasswordPage.vue.

definePageMeta({ middleware: "guest" });
useSeoMeta({ title: "Reset password · E-learning", robots: "noindex" });
</script>

<template>
  <ResetPasswordPage />
</template>
