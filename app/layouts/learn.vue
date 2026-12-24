<script setup lang="ts">
// Header for the learner pages (lesson player, My learning): no ads ever (spec "Ads"). Who is signed in comes from
// the page's own API answer (the lesson page's mode), so this layout asks nothing itself.
// A page sets the prop with `layoutProps` in its definePageMeta.
defineProps<{ stickyHeaderFromLg?: boolean }>();
</script>

<template>
  <div class="min-h-screen">
    <SkipLink />
    <SiteHeader :sticky-from-lg="stickyHeaderFromLg" />
    <main
      id="main-content"
      tabindex="-1"
      class="pb-16 pt-6"
    >
      <slot />
    </main>
  </div>
</template>
