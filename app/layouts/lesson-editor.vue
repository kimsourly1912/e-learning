<script setup lang="ts">
import { provideAuthorLeaveGuard } from "~/utils/author-leave";

// The lesson editor's own shell: no site navigation and no author tabs, so the text gets the screen. The page draws its
// own header (back to the course, the save state, Save). The leave guard is the author pages' one: unsaved edits ask
// before the author leaves. The server decides who is an author, as on every author page.
provideAuthorLeaveGuard();
</script>

<template>
  <div class="min-h-screen">
    <slot />
  </div>
</template>
