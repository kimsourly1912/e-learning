<script setup lang="ts">
import { refreshSignedIn, useSignedIn } from "~/features/auth";
import { carryOverWatchedVideos } from "~/features/learn";

// Header for the public, server-rendered pages (home, catalog, course page). The server renders the visitor view
// (cached for everyone); once in the browser it asks who is signed in and swaps the account links.

const signedIn = useSignedIn();

onMounted(async () => {
  await refreshSignedIn();
  // Back from sign-up or sign-in on a public page: videos watched as a visitor carry over (no points).
  if (signedIn.value) await carryOverWatchedVideos();
});
</script>

<template>
  <div class="min-h-screen">
    <!-- The first Tab stop: past the header, to the page's content. -->
    <a
      href="#main-content"
      class="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-100 focus:border focus:border-default focus:bg-default focus:px-4 focus:py-2"
    >Skip to content</a>
    <SiteHeader />
    <main
      id="main-content"
      tabindex="-1"
      class="pb-16 pt-6"
    >
      <slot />
    </main>
  </div>
</template>
