<script setup lang="ts">
import { useAdminOverview } from "~/features/admin";
import { accessDenied } from "~/features/auth";

// The admin pages (M27): the header, their own menu (a column from lg, a button that opens it below, decision 0088) and the
// page. The pages ask the server, which decides who is an admin.

// The menu's counts and the Overview: asked here, once on mount and once for each page change.
const route = useRoute();
const overview = useAdminOverview();
onMounted(overview.load);
watch(() => route.path, (path) => {
  if (path.startsWith("/admin")) void overview.load();
});
// The admin guard let this account in, but it changed since: another account signed in from another tab, or it is no longer an
// admin. Out of the area, to the same error page (decision 0094).
watch(overview.failure, (failure) => {
  if (failure === "FORBIDDEN") showError(accessDenied());
});
// The next account to open the admin area in this tab starts with no numbers.
onBeforeUnmount(overview.reset);
</script>

<template>
  <div class="flex min-h-screen flex-col">
    <SkipLink />
    <SiteHeader area="admin" />
    <AdminSubBar class="lg:hidden" />
    <!-- The header's container, so the menu starts under the logo and the page ends under the avatar, in the middle of a
         wide screen (decision 0088). w-full: in this column its auto margins would shrink it to what it holds. -->
    <UContainer class="w-full flex-1 pb-12 pt-5 lg:flex lg:gap-8">
      <!-- The menu stays under the header and scrolls by itself. -ms-2.5 puts its icons under the logo. -->
      <div class="-ms-2.5 hidden w-48 shrink-0 lg:block">
        <div class="sticky top-19.25 max-h-lesson-side overflow-y-auto">
          <AdminMenu />
        </div>
      </div>
      <main
        id="main-content"
        tabindex="-1"
        class="min-w-0 flex-1"
      >
        <slot />
      </main>
    </UContainer>
  </div>
</template>
