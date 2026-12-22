<script setup lang="ts">
import SettingsPage from "~/features/profiles/components/SettingsPage.vue";

// The settings page. See SettingsPage.vue.

definePageMeta({ middleware: "signed-in" });
useSeoMeta({ title: "Settings · E-learning", robots: "noindex" });
</script>

<template>
  <SettingsPage />
</template>
