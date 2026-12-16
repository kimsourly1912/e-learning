<script setup lang="ts">
import type { NuxtError } from "#app";

const props = defineProps<{ error: NuxtError }>();

interface ErrorView {
  title: string;
  description: string;
  illustration: string;
}

const unavailable: ErrorView = {
  title: "Service unavailable",
  description: "E-learning is temporarily unavailable. Please try again in a few minutes.",
  illustration: "unavailable",
};

const serverError: ErrorView = {
  title: "Something went wrong",
  description: "We couldn't load this page. Please try again in a few minutes.",
  illustration: "server",
};

const fallback: ErrorView = {
  title: "We couldn't open this page",
  description: "Return to the home page to find what you were looking for.",
  illustration: "unexpected",
};

const views: Partial<Record<number, ErrorView>> = {
  400: {
    title: "Invalid request",
    description: "Check the link you opened and try again.",
    illustration: "request",
  },
  401: {
    title: "Sign-in required",
    description: "Sign in to your E-learning account to view this page.",
    illustration: "access",
  },
  403: {
    title: "Access denied",
    description: "Your account doesn't have permission to view this page.",
    illustration: "access",
  },
  404: {
    title: "Page not found",
    description: "The page may have moved, or the link may be out of date.",
    illustration: "not-found",
  },
  408: {
    title: "Request timed out",
    description: "The page took too long to respond. Please try again.",
    illustration: "wait",
  },
  409: {
    title: "The request conflicted with a recent change",
    description: "Reopen the page for the latest information and try again.",
    illustration: "request",
  },
  410: {
    title: "Page no longer available",
    description: "This page has been removed. You can find other courses from the home page.",
    illustration: "not-found",
  },
  429: {
    title: "Too many requests",
    description: "Wait a moment before trying again.",
    illustration: "wait",
  },
  502: unavailable,
  503: unavailable,
  504: {
    title: "Service timed out",
    description: "A service took too long to respond. Please try again in a few minutes.",
    illustration: "wait",
  },
};

const missingViews = new Map([
  ["Course not found", "The course may have moved, or it may no longer be available."],
  ["Lesson not found", "The lesson may have moved, or it may no longer be available."],
]);

const status = computed(() => props.error.status ?? props.error.statusCode ?? 500);
const view = computed(() => {
  const statusText = props.error.statusText ?? props.error.statusMessage ?? "";
  const missingDescription = status.value === 404 ? missingViews.get(statusText) : undefined;
  if (missingDescription) {
    return { title: statusText, description: missingDescription, illustration: "not-found" };
  }

  return views[status.value] ?? (status.value >= 500 && status.value < 600 ? serverError : fallback);
});

const home = useRuntimeConfig().app.baseURL;
useSeoMeta({ title: () => `${view.value.title} · E-learning`, robots: "noindex" });
</script>

<template>
  <main class="grid min-h-svh place-items-center py-8 sm:py-12" aria-labelledby="error-title">
    <UContainer class="w-full max-w-5xl">
      <div class="grid overflow-hidden border border-default bg-default md:grid-cols-2">
        <div class="self-center p-6 sm:p-10">
          <p class="text-2xs font-medium uppercase tracking-label text-muted tabular-nums">Error {{ status }}</p>
          <h1 id="error-title" class="mt-3 text-3xl font-semibold tracking-tight text-highlighted">
            {{ view.title }}
          </h1>
          <p class="mt-2 text-sm text-muted">{{ view.description }}</p>
          <!-- A full navigation also works after a failed Nuxt plugin or without JavaScript. -->
          <UButton :to="home" external class="mt-6" icon="i-lucide-arrow-left" label="Go back home" />
        </div>
        <img
          :src="`${home}errors/${view.illustration}.svg`"
          alt=""
          width="480"
          height="320"
          class="h-full w-full border-t border-default object-cover md:border-t-0 md:border-l"
        >
      </div>
    </UContainer>
  </main>
</template>
