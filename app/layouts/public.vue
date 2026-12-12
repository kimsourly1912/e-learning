<script setup lang="ts">
import { refreshSignedIn, useSignedIn } from "~/features/auth";
import { signInPath, signUpPath } from "~/features/catalog";
import { carryOverWatchedVideos } from "~/features/learn";

// Header for the public, server-rendered pages (home, catalog, course page). The server renders the visitor view
// (cached for everyone); once in the browser it asks who is signed in and swaps the account links.

const route = useRoute();
const signedIn = useSignedIn();

onMounted(async () => {
  await refreshSignedIn();
  // Back from sign-up or sign-in on a public page: videos watched as a visitor carry over (no points).
  if (signedIn.value) await carryOverWatchedVideos();
});
</script>

<template>
  <div class="min-h-screen">
    <header class="border-b border-default">
      <UContainer class="flex h-14 items-center justify-between gap-4">
        <div class="flex items-center gap-6">
          <NuxtLink
            to="/"
            class="font-semibold"
          >
            E-learning
          </NuxtLink>
          <NuxtLink
            to="/courses"
            class="text-sm text-muted hover:text-default"
          >
            Courses
          </NuxtLink>
          <NuxtLink
            to="/leaderboard"
            class="text-sm text-muted hover:text-default"
          >
            Leaderboard
          </NuxtLink>
        </div>
        <nav class="flex items-center gap-4 text-sm">
          <!-- /settings and /sign-up show Turnstile and need their own CSP: plain links, full page loads. -->
          <template v-if="signedIn">
            <NuxtLink
              to="/my-learning"
              class="text-muted hover:text-default"
            >
              My learning
            </NuxtLink>
            <a
              href="/settings"
              class="text-muted hover:text-default"
            >Settings</a>
          </template>
          <template v-else>
            <NuxtLink
              :to="signInPath(route.fullPath)"
              class="text-muted hover:text-default"
            >
              Sign in
            </NuxtLink>
            <UButton
              :href="signUpPath(route.fullPath)"
              external
              size="sm"
              label="Sign up free"
            />
          </template>
        </nav>
      </UContainer>
    </header>
    <main>
      <slot />
    </main>
  </div>
</template>
