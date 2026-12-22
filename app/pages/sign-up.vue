<script setup lang="ts">
import SignUpPage from "~/features/auth/components/SignUpPage.vue";

// The sign-up page. See SignUpPage.vue.

definePageMeta({ middleware: "guest" });
useSeoMeta({ title: "Sign up · E-learning", robots: "noindex" });
</script>

<template>
  <SignUpPage />
</template>
