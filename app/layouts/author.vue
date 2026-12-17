<script setup lang="ts">
import { provideAuthorLeaveGuard } from "~/utils/author-leave";

// Header for the author pages: a link back to the author area instead of My learning. The pages themselves ask the
// server, which decides who is an author.
provideAuthorLeaveGuard();
</script>

<template>
  <div class="min-h-screen">
    <SiteHeader area="author" />
    <AuthorSubBar />
    <main class="pb-16 pt-6">
      <slot />
    </main>
  </div>
</template>
