<script setup lang="ts">
import { API_KEY_GUIDE_ANCHOR } from "~/features/api-keys/utils/guide";

// "Use an API key" on /course-format: a short pointer to the public docs (decision 0074), which hold the steps, the
// commands and the answers. The heading keeps its old anchor, so old links still land here.
</script>

<template>
  <section
    class="space-y-3"
    :aria-labelledby="API_KEY_GUIDE_ANCHOR"
    data-testid="api-key-guide"
  >
    <h2
      :id="API_KEY_GUIDE_ANCHOR"
      class="scroll-mt-20 text-xl font-semibold"
    >
      Use an API key
    </h2>
    <p class="text-muted">
      An API key lets a script or an AI agent send course files to your drafts. It can't publish, delete or read
      answers.
    </p>
    <ul class="list-disc space-y-1 pl-5 text-muted">
      <li>
        <NuxtLink
          to="/docs"
          class="underline"
        >Quick start</NuxtLink>: make a key and import your first course.
      </li>
      <li>
        <NuxtLink
          to="/docs/api"
          class="underline"
        >API reference</NuxtLink>: every call, limit and error, with examples.
      </li>
    </ul>
  </section>
</template>
