<script setup lang="ts">
import { useSignedIn } from "~/features/auth";
import { signInPath, signUpPath } from "~/features/catalog";

// Header for the learner pages (lesson player, My learning): no ads ever (spec "Ads"). Who is signed in comes from
// the page's own API answer (the lesson page's mode), so this layout asks nothing itself.

const route = useRoute();
const signedIn = useSignedIn();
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
          <template v-if="signedIn">
            <NuxtLink
              to="/my-learning"
              class="text-muted hover:text-default"
            >
              My learning
            </NuxtLink>
            <!-- /settings shows Turnstile and needs its own CSP: a plain link, a full page load. -->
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
