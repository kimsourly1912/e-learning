<script setup lang="ts">
import VerifyEmailPage from "~/features/auth/components/VerifyEmailPage.vue";

// The verify email page. See VerifyEmailPage.vue.

definePageMeta({ middleware: "guest" });
useSeoMeta({ title: "Verify email · E-learning", robots: "noindex" });
</script>

<template>
  <VerifyEmailPage />
</template>
