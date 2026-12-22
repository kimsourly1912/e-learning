<script setup lang="ts">
// The admin pages (M27): the header and their own tabs. The pages ask the server, which decides who is an admin.
</script>

<template>
  <div class="min-h-screen">
    <SiteHeader />
    <AdminSubBar />
    <main class="pb-16 pt-6">
      <slot />
    </main>
  </div>
</template>
