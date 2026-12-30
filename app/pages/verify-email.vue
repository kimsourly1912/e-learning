<script setup lang="ts">
import VerifyEmailPage from "~/features/auth/components/VerifyEmailPage.vue";

// Where the emailed link of a new account leads. See VerifyEmailPage.vue.

definePageMeta({ middleware: "guest" });
useSeoMeta({ title: "Finish creating your account · E-learning", robots: "noindex" });
</script>

<template>
  <VerifyEmailPage />
</template>
