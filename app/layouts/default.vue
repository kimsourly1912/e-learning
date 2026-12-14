<script setup lang="ts">
import { refreshSignedIn } from "~/features/auth";

// Header for the pages that name no layout: the leaderboard, settings, and signing in, up and back. They are SPA
// pages, so once in the browser the layout asks who is signed in, for the account links only.

onMounted(refreshSignedIn);
</script>

<template>
  <div class="min-h-screen">
    <SiteHeader />
    <main class="pb-16 pt-6">
      <slot />
    </main>
  </div>
</template>
