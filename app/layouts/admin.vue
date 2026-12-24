<script setup lang="ts">
import { useAdminOverview } from "~/features/admin";

// The admin pages (M27): the header, their own menu (a column from lg, a row of tabs below it, decision 0084) and the
// page. The pages ask the server, which decides who is an admin.

// The menu's counts and the Overview: asked here, once on mount and once for each page change.
const route = useRoute();
const overview = useAdminOverview();
onMounted(overview.load);
watch(() => route.path, (path) => {
  if (path.startsWith("/admin")) void overview.load();
});
// The next account to open the admin area in this tab starts with no numbers.
onBeforeUnmount(overview.reset);
</script>

<template>
  <div class="flex min-h-screen flex-col">
    <SkipLink />
    <SiteHeader area="admin" />
    <AdminSubBar class="lg:hidden" />
    <!-- The header's container, so the menu starts under the logo and the page ends under the avatar (decision 0084).
         w-full: in this column its auto margins would shrink it to what it holds. -->
    <UContainer class="w-full flex-1 lg:flex">
      <!-- The borders run the page's height; the menu inside stays under the header and scrolls by itself. -->
      <div class="hidden w-48 shrink-0 border-x border-default bg-default lg:block">
        <div class="sticky top-14.25 max-h-lesson-side overflow-y-auto p-3">
          <AdminMenu />
        </div>
      </div>
      <main
        id="main-content"
        tabindex="-1"
        class="min-w-0 flex-1 pb-16 pt-6 lg:ps-6"
      >
        <slot />
      </main>
    </UContainer>
  </div>
</template>
