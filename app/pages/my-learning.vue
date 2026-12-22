<script setup lang="ts">
import MyLearningPage from "~/features/me/components/MyLearningPage.vue";

// My learning. See MyLearningPage.vue.

definePageMeta({ layout: "learn", middleware: "signed-in" });
useSeoMeta({ title: "My learning · E-learning", robots: "noindex" });
</script>

<template>
  <MyLearningPage />
</template>
