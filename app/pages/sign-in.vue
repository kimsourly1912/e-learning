<script setup lang="ts">
import SignInPage from "~/features/auth/components/SignInPage.vue";

// The sign-in page. See SignInPage.vue.

definePageMeta({ middleware: "guest" });
useSeoMeta({ title: "Sign in · E-learning", robots: "noindex" });
</script>

<template>
  <SignInPage />
</template>
